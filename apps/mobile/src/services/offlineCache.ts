import * as SQLite from 'expo-sqlite';

export interface QueuedOfflineMutation {
  id: number;
  userId: string;
  kind: 'SUBMIT_LEAVE' | 'CANCEL_LEAVE';
  payloadJson: string;
  idempotencyKey: string;
  createdAt: string;
  attempts: number;
  lastError?: string;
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
          last_error TEXT
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function saveSnapshot<T>(userId: string, cacheKey: string, data: T): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO cached_snapshots (user_id, cache_key, payload_json, updated_at)
     VALUES (?, ?, ?, ?)`,
    userId,
    cacheKey,
    JSON.stringify(data),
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
  try {
    return { data: JSON.parse(row.payload_json) as T, updatedAt: row.updated_at };
  } catch {
    return null;
  }
}

export async function enqueueOfflineMutation(params: {
  userId: string;
  kind: 'SUBMIT_LEAVE' | 'CANCEL_LEAVE';
  payload: Record<string, any>;
  idempotencyKey: string;
}): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO offline_queue (user_id, kind, payload_json, idempotency_key, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    params.userId,
    params.kind,
    JSON.stringify(params.payload),
    params.idempotencyKey,
    new Date().toISOString()
  );
}

export async function listQueuedMutations(userId: string): Promise<QueuedOfflineMutation[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: number;
    user_id: string;
    kind: 'SUBMIT_LEAVE' | 'CANCEL_LEAVE';
    payload_json: string;
    idempotency_key: string;
    created_at: string;
    attempts: number;
    last_error: string | null;
  }>(`SELECT * FROM offline_queue WHERE user_id = ? ORDER BY id ASC`, userId);

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    kind: r.kind,
    payloadJson: r.payload_json,
    idempotencyKey: r.idempotency_key,
    createdAt: r.created_at,
    attempts: r.attempts,
    lastError: r.last_error || undefined,
  }));
}

export async function removeQueuedMutation(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM offline_queue WHERE id = ?`, id);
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
