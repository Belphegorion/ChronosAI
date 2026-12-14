import * as SQLite from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { gcm } from '@noble/ciphers/aes';
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from '@noble/ciphers/utils';

const KEY_SQLITE_AES = 'chronosai_sqlite_aes_key';
const ENC_PREFIX = 'enc:v1:';

export type OfflineQueueStatus = 'PENDING' | 'FAILED_REVIEW';

export interface QueuedOfflineMutation {
  id: number;
  userId: string;
  kind: 'SUBMIT_LEAVE' | 'CANCEL_LEAVE';
  payloadJson: string;
  idempotencyKey: string;
  createdAt: string;
  attempts: number;
  status: OfflineQueueStatus;
  lastError?: string;
}

export function encryptCachePayload(
  plaintext: string,
  keyBytes: Uint8Array,
  nonceBytes: Uint8Array
): string {
  const cipher = gcm(keyBytes, nonceBytes);
  const encrypted = cipher.encrypt(utf8ToBytes(plaintext));
  return `${ENC_PREFIX}${bytesToHex(nonceBytes)}:${bytesToHex(encrypted)}`;
}

export function decryptCachePayload(stored: string, keyBytes: Uint8Array): string {
  if (!stored.startsWith(ENC_PREFIX)) {
    return stored;
  }
  const rest = stored.slice(ENC_PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep <= 0) {
    throw new Error('Malformed encrypted offline payload');
  }
  const nonceHex = rest.slice(0, sep);
  const cipherHex = rest.slice(sep + 1);
  const cipher = gcm(keyBytes, hexToBytes(nonceHex));
  const plainBytes = cipher.decrypt(hexToBytes(cipherHex));
  return bytesToUtf8(plainBytes);
}

let cachedAesKeyPromise: Promise<Uint8Array> | null = null;

async function getSqliteAesKey(): Promise<Uint8Array> {
  if (!cachedAesKeyPromise) {
    cachedAesKeyPromise = (async () => {
      const existingHex = await SecureStore.getItemAsync(KEY_SQLITE_AES);
      if (existingHex && /^[0-9a-f]{64}$/i.test(existingHex)) {
        return hexToBytes(existingHex);
      }
      const keyBytes = await Crypto.getRandomBytesAsync(32);
      await SecureStore.setItemAsync(KEY_SQLITE_AES, bytesToHex(keyBytes), {
        keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
      }).catch(async () => {
        await SecureStore.setItemAsync(KEY_SQLITE_AES, bytesToHex(keyBytes));
      });
      return keyBytes;
    })();
  }
  return cachedAesKeyPromise;
}

async function encryptForSqlite(data: unknown): Promise<string> {
  const key = await getSqliteAesKey();
  const nonce = await Crypto.getRandomBytesAsync(12);
  return encryptCachePayload(JSON.stringify(data), key, nonce);
}

async function decryptFromSqlite<T>(raw: string): Promise<T | null> {
  try {
    if (!raw.startsWith(ENC_PREFIX)) {
      return JSON.parse(raw) as T;
    }
    const key = await getSqliteAesKey();
    const plain = decryptCachePayload(raw, key);
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('chronosai_teacher_v1.db');
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS cached_snapshots (
          user_id TEXT NOT NULL,
          cache_key TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (user_id, cache_key)
        );
        CREATE TABLE IF NOT EXISTS offline_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING',
          last_error TEXT
        );
      `);
      // Upgrade older databases created before the status column existed
      await db
        .execAsync(`ALTER TABLE offline_queue ADD COLUMN status TEXT NOT NULL DEFAULT 'PENDING';`)
        .catch(() => undefined);
      return db;
    })();
  }
  return dbPromise;
}

export async function saveSnapshot<T>(userId: string, cacheKey: string, data: T): Promise<void> {
  const db = await getDb();
  const encryptedPayload = await encryptForSqlite(data);
  await db.runAsync(
    `INSERT OR REPLACE INTO cached_snapshots (user_id, cache_key, payload_json, updated_at)
     VALUES (?, ?, ?, ?)`,
    userId,
    cacheKey,
    encryptedPayload,
    new Date().toISOString()
  );
}

export async function loadSnapshot<T>(
  userId: string,
  cacheKey: string
): Promise<{ data: T; updatedAt: string } | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ payload_json: string; updated_at: string }>(
    `SELECT payload_json, updated_at FROM cached_snapshots WHERE user_id = ? AND cache_key = ?`,
    userId,
    cacheKey
  );
  if (!row) return null;
  const parsed = await decryptFromSqlite<T>(row.payload_json);
  if (parsed === null) return null;
  return { data: parsed, updatedAt: row.updated_at };
}

export async function enqueueOfflineMutation(params: {
  userId: string;
  kind: 'SUBMIT_LEAVE' | 'CANCEL_LEAVE';
  payload: Record<string, any>;
  idempotencyKey: string;
}): Promise<void> {
  const db = await getDb();
  const encryptedPayload = await encryptForSqlite(params.payload);
  await db.runAsync(
    `INSERT OR IGNORE INTO offline_queue (user_id, kind, payload_json, idempotency_key, created_at, status)
     VALUES (?, ?, ?, ?, ?, 'PENDING')`,
    params.userId,
    params.kind,
    encryptedPayload,
    params.idempotencyKey,
    new Date().toISOString()
  );
}

interface RawQueueRow {
  id: number;
  user_id: string;
  kind: 'SUBMIT_LEAVE' | 'CANCEL_LEAVE';
  payload_json: string;
  idempotency_key: string;
  created_at: string;
  attempts: number;
  status?: OfflineQueueStatus;
  last_error: string | null;
}

async function mapQueueRows(rows: RawQueueRow[]): Promise<QueuedOfflineMutation[]> {
  const out: QueuedOfflineMutation[] = [];
  for (const r of rows) {
    let decodedJson = r.payload_json;
    if (r.payload_json.startsWith(ENC_PREFIX)) {
      const obj = await decryptFromSqlite<Record<string, any>>(r.payload_json);
      if (!obj) continue;
      decodedJson = JSON.stringify(obj);
    }
    out.push({
      id: r.id,
      userId: r.user_id,
      kind: r.kind,
      payloadJson: decodedJson,
      idempotencyKey: r.idempotency_key,
      createdAt: r.created_at,
      attempts: r.attempts,
      status: r.status === 'FAILED_REVIEW' ? 'FAILED_REVIEW' : 'PENDING',
      lastError: r.last_error || undefined,
    });
  }
  return out;
}

export async function listQueuedMutations(userId: string): Promise<QueuedOfflineMutation[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<RawQueueRow>(
    `SELECT * FROM offline_queue WHERE user_id = ? AND (status IS NULL OR status = 'PENDING') ORDER BY id ASC`,
    userId
  );
  return mapQueueRows(rows);
}

export async function listFailedQueueMutations(userId: string): Promise<QueuedOfflineMutation[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<RawQueueRow>(
    `SELECT * FROM offline_queue WHERE user_id = ? AND status = 'FAILED_REVIEW' ORDER BY id DESC`,
    userId
  );
  return mapQueueRows(rows);
}

export async function removeQueuedMutation(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM offline_queue WHERE id = ?`, id);
}

export async function markQueueMutationFailedReview(
  id: number,
  errorMessage: string
): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE offline_queue SET status = 'FAILED_REVIEW', attempts = attempts + 1, last_error = ? WHERE id = ?`,
    errorMessage.slice(0, 300),
    id
  );
}

export async function recordQueueAttemptError(id: number, errorMessage: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE offline_queue SET attempts = attempts + 1, last_error = ? WHERE id = ?`,
    errorMessage.slice(0, 300),
    id
  );
}

export async function purgeUserOfflineData(userId?: string): Promise<void> {
  const db = await getDb();
  if (userId) {
    await db.runAsync(`DELETE FROM cached_snapshots WHERE user_id = ?`, userId);
    await db.runAsync(`DELETE FROM offline_queue WHERE user_id = ?`, userId);
  } else {
    await db.execAsync(`DELETE FROM cached_snapshots; DELETE FROM offline_queue;`);
  }
}
