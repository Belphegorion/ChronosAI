import { Redis } from 'ioredis';

const DEFAULT_TTL_SECONDS = 300;
const memoryCache = new Map<string, { value: string; expiresAt: number }>();
const memoryTenantVersions = new Map<string, number>();

let sharedRedisClient: Redis | null = null;
let sharedRedisUrl: string | null = null;
let pendingRedisConnect: Promise<Redis | null> | null = null;
let redisUnavailableUntil = 0;

function waitForRedisReady(client: Redis, timeoutMs = 1000): Promise<boolean> {
  if (client.status === 'ready') return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve(client.status === 'ready');
    }, timeoutMs);
    const onReady = () => {
      cleanup();
      resolve(true);
    };
    const onFail = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      clearTimeout(timer);
      client.off('ready', onReady);
      client.off('error', onFail);
      client.off('end', onFail);
    };
    client.once('ready', onReady);
    client.once('error', onFail);
    client.once('end', onFail);
  });
}

async function getRedisClient(redisUrl?: string): Promise<Redis | null> {
  if (process.env.NODE_ENV === 'test' && process.env.ENABLE_REDIS_IN_TEST !== 'true') {
    return null;
  }
  if (!redisUrl) return null;
  if (Date.now() < redisUnavailableUntil) return null;

  if (sharedRedisClient && sharedRedisUrl !== redisUrl) {
    try {
      sharedRedisClient.disconnect(false);
    } catch {
      // ignore disconnect errors when reconfiguring URL
    }
    sharedRedisClient = null;
    sharedRedisUrl = null;
    pendingRedisConnect = null;
  }

  if (!sharedRedisClient || sharedRedisClient.status === 'end') {
    try {
      sharedRedisUrl = redisUrl;
      sharedRedisClient = new Redis(redisUrl, {
        lazyConnect: true,
        connectTimeout: 1000,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      });
      sharedRedisClient.on('error', () => {
        redisUnavailableUntil = Date.now() + 30_000;
      });
    } catch {
      redisUnavailableUntil = Date.now() + 30_000;
      return null;
    }
  }

  if (sharedRedisClient.status === 'ready') {
    return sharedRedisClient;
  }

  if (!pendingRedisConnect) {
    const client = sharedRedisClient;
    pendingRedisConnect = (async () => {
      try {
        if (client.status === 'wait' || client.status === 'end') {
          await client.connect();
        }
        const isReady = await waitForRedisReady(client, 1000);
        if (!isReady) {
          redisUnavailableUntil = Date.now() + 30_000;
          return null;
        }
        return client;
      } catch {
        redisUnavailableUntil = Date.now() + 30_000;
        return null;
      } finally {
        pendingRedisConnect = null;
      }
    })();
  }

  return pendingRedisConnect;
}

export async function getTenantCalendarCacheVersion(
  institutionId: string,
  redisUrl?: string
): Promise<number> {
  const redis = await getRedisClient(redisUrl);
  if (redis) {
    try {
      const val = await redis.get(`cal:ver:${institutionId}`);
      if (val) return Number(val) || 1;
    } catch {
      redisUnavailableUntil = Date.now() + 30_000;
    }
  }
  return memoryTenantVersions.get(institutionId) ?? 1;
}

export async function invalidateTenantCalendarCache(
  institutionId: string,
  redisUrl?: string
): Promise<number> {
  const nextLocal = (memoryTenantVersions.get(institutionId) ?? 1) + 1;
  memoryTenantVersions.set(institutionId, nextLocal);

  // Evict local cached entries for this tenant
  const prefix = `cal:${institutionId}:`;
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }

  const redis = await getRedisClient(redisUrl);
  if (redis) {
    try {
      const nextRemote = await redis.incr(`cal:ver:${institutionId}`);
      memoryTenantVersions.set(institutionId, nextRemote);
      return nextRemote;
    } catch {
      redisUnavailableUntil = Date.now() + 30_000;
    }
  }
  return nextLocal;
}

export async function getCachedCalendarValue<T>(
  key: string,
  redisUrl?: string
): Promise<T | null> {
  const redis = await getRedisClient(redisUrl);
  if (redis) {
    try {
      const raw = await redis.get(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {
      redisUnavailableUntil = Date.now() + 30_000;
    }
  }

  const local = memoryCache.get(key);
  if (!local) return null;
  if (local.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return JSON.parse(local.value) as T;
}

export async function setCachedCalendarValue(
  key: string,
  value: unknown,
  ttlSeconds = DEFAULT_TTL_SECONDS,
  redisUrl?: string
): Promise<void> {
  const serialized = JSON.stringify(value);
  if (memoryCache.size > 500) {
    // Bounded eviction of oldest entry
    const firstKey = memoryCache.keys().next().value;
    if (firstKey) memoryCache.delete(firstKey);
  }
  memoryCache.set(key, {
    value: serialized,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });

  const redis = await getRedisClient(redisUrl);
  if (redis) {
    try {
      await redis.set(key, serialized, 'EX', ttlSeconds);
    } catch {
      redisUnavailableUntil = Date.now() + 30_000;
    }
  }
}

export function clearMemoryCalendarCacheForTest(): void {
  memoryCache.clear();
  memoryTenantVersions.clear();
}
