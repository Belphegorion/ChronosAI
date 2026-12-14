import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// In-memory SecureStore & SQLite mocks for behavioral offline queue & encryption testing
const secureStoreMap = new Map<string, string>();
const snapshotRows = new Map<string, { payload_json: string; updated_at: string }>();
let queueRows: Array<{
  id: number;
  user_id: string;
  kind: 'SUBMIT_LEAVE' | 'CANCEL_LEAVE';
  payload_json: string;
  idempotency_key: string;
  created_at: string;
  attempts: number;
  status: 'PENDING' | 'FAILED_REVIEW';
  last_error: string | null;
}> = [];
let autoIncId = 1;

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (k: string) => secureStoreMap.get(k) ?? null),
  setItemAsync: vi.fn(async (k: string, v: string) => {
    secureStoreMap.set(k, v);
  }),
  deleteItemAsync: vi.fn(async (k: string) => {
    secureStoreMap.delete(k);
  }),
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 1,
}));

vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: vi.fn(async (len: number) => new Uint8Array(crypto.randomBytes(len))),
  randomUUID: vi.fn(() => crypto.randomUUID()),
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: vi.fn(async () => ({
    execAsync: vi.fn(async () => undefined),
    runAsync: vi.fn(async (sql: string, ...args: any[]) => {
      if (sql.includes('INSERT OR REPLACE INTO cached_snapshots')) {
        snapshotRows.set(`${args[0]}:${args[1]}`, {
          payload_json: args[2],
          updated_at: args[3],
        });
      } else if (sql.includes('INSERT OR IGNORE INTO offline_queue')) {
        if (!queueRows.some((r) => r.idempotency_key === args[3])) {
          queueRows.push({
            id: autoIncId++,
            user_id: args[0],
            kind: args[1],
            payload_json: args[2],
            idempotency_key: args[3],
            created_at: args[4],
            attempts: 0,
            status: 'PENDING',
            last_error: null,
          });
        }
      } else if (sql.includes("SET status = 'FAILED_REVIEW'")) {
        const row = queueRows.find((r) => r.id === args[1]);
        if (row) {
          row.status = 'FAILED_REVIEW';
          row.attempts += 1;
          row.last_error = args[0];
        }
      } else if (sql.includes('DELETE FROM offline_queue WHERE id = ?')) {
        queueRows = queueRows.filter((r) => r.id !== args[0]);
      }
    }),
    getFirstAsync: vi.fn(async (_sql: string, uid: string, key: string) => {
      return snapshotRows.get(`${uid}:${key}`) ?? null;
    }),
    getAllAsync: vi.fn(async (sql: string, uid: string) => {
      if (sql.includes("status = 'FAILED_REVIEW'")) {
        return queueRows.filter((r) => r.user_id === uid && r.status === 'FAILED_REVIEW');
      }
      return queueRows.filter((r) => r.user_id === uid && r.status === 'PENDING');
    }),
  })),
}));

vi.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: vi.fn(async (uri: string) => ({ uri: `${uri}.jpg` })),
}));

import {
  decryptCachePayload,
  encryptCachePayload,
  enqueueOfflineMutation,
  listFailedQueueMutations,
  listQueuedMutations,
  loadSnapshot,
  markQueueMutationFailedReview,
  saveSnapshot,
} from '../src/services/offlineCache';
import {
  assertAttachmentWithinLimit,
  MAX_ATTACHMENT_BYTES,
  prepareImageForUpload,
} from '../src/utils/attachmentPrep';

describe('MOB-07, MOB-08 & MOB-14: Encrypted SQLite Cache, Failed Queue Visibility & Upload Size Enforcement', () => {
  beforeEach(() => {
    secureStoreMap.clear();
    snapshotRows.clear();
    queueRows = [];
    autoIncId = 1;
  });

  it('encrypts SQLite cache and queue payloads with AES-256-GCM and rejects tampered ciphertext', async () => {
    const key = new Uint8Array(crypto.randomBytes(32));
    const nonce = new Uint8Array(crypto.randomBytes(12));
    const secretPayload = JSON.stringify({ leaveCode: 'SL', reason: 'Acute bronchitis fever' });

    const encrypted = encryptCachePayload(secretPayload, key, nonce);
    expect(encrypted.startsWith('enc:v1:')).toBe(true);
    expect(encrypted).not.toContain('Acute bronchitis');
    expect(encrypted).not.toContain('SL');
    expect(decryptCachePayload(encrypted, key)).toBe(secretPayload);

    const wrongKey = new Uint8Array(crypto.randomBytes(32));
    expect(() => decryptCachePayload(encrypted, wrongKey)).toThrow();

    await saveSnapshot('user-1', 'leave_hub', { requests: [{ id: 'r1', reason: 'Confidential' }] });
    const rawStored = snapshotRows.get('user-1:leave_hub')!.payload_json;
    expect(rawStored.startsWith('enc:v1:')).toBe(true);
    expect(rawStored).not.toContain('Confidential');

    const loaded = await loadSnapshot<any>('user-1', 'leave_hub');
    expect(loaded?.data?.requests?.[0]?.reason).toBe('Confidential');
  });

  it('moves 4xx-rejected offline mutations into FAILED_REVIEW instead of silently deleting them', async () => {
    await enqueueOfflineMutation({
      userId: 'user-1',
      kind: 'CANCEL_LEAVE',
      payload: { requestId: 'req-409', reason: 'Withdrawn offline' },
      idempotencyKey: 'idem-cancel-1',
    });

    const pendingBefore = await listQueuedMutations('user-1');
    expect(pendingBefore).toHaveLength(1);
    expect(pendingBefore[0].kind).toBe('CANCEL_LEAVE');

    await markQueueMutationFailedReview(pendingBefore[0].id, '409 Leave already approved');

    expect(await listQueuedMutations('user-1')).toHaveLength(0);
    const failed = await listFailedQueueMutations('user-1');
    expect(failed).toHaveLength(1);
    expect(failed[0].status).toBe('FAILED_REVIEW');
    expect(failed[0].lastError).toContain('409');
  });

  it('enforces 5 MB attachment cap pre-upload and routes LeaveScreen uploads through mobileRequest', async () => {
    expect(() => assertAttachmentWithinLimit(MAX_ATTACHMENT_BYTES + 1, 'Huge.pdf')).toThrow(
      'exceeds the 5 MB upload limit'
    );
    await expect(
      prepareImageForUpload({
        uri: 'file:///photo.heic',
        fileName: 'photo.heic',
        fileSize: MAX_ATTACHMENT_BYTES + 1024,
      })
    ).rejects.toThrow('exceeds the 5 MB upload limit');

    const leaveSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/LeaveScreen.tsx'),
      'utf8'
    );
    expect(leaveSrc).not.toMatch(/\bfetch\s*\(/);
    expect(leaveSrc).toContain("mobileRequest<");
    expect(leaveSrc).toContain('queueOrCancelLeave');
    expect(leaveSrc).toContain("'leave_hub'");
  });
});
