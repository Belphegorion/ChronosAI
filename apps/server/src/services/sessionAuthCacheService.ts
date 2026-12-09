import { Redis } from 'ioredis';
import { Types } from 'mongoose';
import type { UserStatus } from '@chronosai/shared-types';
import { User } from '../models/index.js';

export interface CachedUserSessionState {
  tokenVersion: number;
  status: UserStatus;
}

const MEMORY_TTL_MS = 60 * 1000;
const REDIS_TTL_SECONDS = 15 * 60;
const memorySessionCache = new Map<string, { value: CachedUserSessionState; expiresAt: number }>();

let sharedRedisClient: Redis | null = null;
let sharedRedisUrl: string | null = null;
let redisUnavailableUntil = 0;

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
      // ignore
    }
    sharedRedisClient = null;
    sharedRedisUrl = null;
  }

  if (!sharedRedisClient || sharedRedisClient.status === 'end') {
    try {
      sharedRedisUrl = redisUrl;
      sharedRedisClient = new Redis(redisUrl, {
        lazyConnect: true,
        connectTimeout: 800,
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

  if (sharedRedisClient.status === 'ready') return sharedRedisClient;
  try {
    if (sharedRedisClient.status === 'wait' || sharedRedisClient.status === 'end') {
      await sharedRedisClient.connect();
    }
    return (sharedRedisClient.status as string) === 'ready' ? sharedRedisClient : null;
  } catch {
    redisUnavailableUntil = Date.now() + 30_000;
    return null;
  }
}

function redisKey(userId: string): string {
  return `auth:session_state:${userId}`;
}

export async function getUserSessionState(
  userId: string,
  redisUrl?: string
): Promise<CachedUserSessionState | null> {
  const client = await getRedisClient(redisUrl);
  if (client) {
    try {
      const raw = await client.get(redisKey(userId));
      if (raw) {
        const parsed = JSON.parse(raw) as CachedUserSessionState;
        if (typeof parsed.tokenVersion === 'number' && typeof parsed.status === 'string') {
          return parsed;
        }
      }
    } catch {
      // Fall through to MongoDB
    }
  } else {
    const mem = memorySessionCache.get(userId);
    if (mem && mem.expiresAt > Date.now()) {
      return mem.value;
    }
    memorySessionCache.delete(userId);
  }

  if (!Types.ObjectId.isValid(userId)) {
    return null;
  }

  const user = await User.findById(userId)
    .select('tokenVersion status')
    .setOptions({ skipTenantScoping: true })
    .lean();

  if (!user) {
    return null;
  }

  const state: CachedUserSessionState = {
    tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
    status: (user.status || 'ACTIVE') as UserStatus,
  };

  memorySessionCache.set(userId, {
    value: state,
    expiresAt: Date.now() + MEMORY_TTL_MS,
  });

  if (client) {
    await client
      .set(redisKey(userId), JSON.stringify(state), 'EX', REDIS_TTL_SECONDS)
      .catch(() => undefined);
  }

  return state;
}

export async function invalidateUserSessionState(
  userId: string,
  nextState?: CachedUserSessionState,
  redisUrl?: string
): Promise<void> {
  if (nextState) {
    memorySessionCache.set(userId, {
      value: nextState,
      expiresAt: Date.now() + MEMORY_TTL_MS,
    });
  } else {
    memorySessionCache.delete(userId);
  }

  const client = await getRedisClient(redisUrl);
  if (client) {
    if (nextState) {
      await client
        .set(redisKey(userId), JSON.stringify(nextState), 'EX', REDIS_TTL_SECONDS)
        .catch(() => undefined);
    } else {
      await client.del(redisKey(userId)).catch(() => undefined);
    }
  }
}

export function clearMemorySessionCacheForTest(): void {
  memorySessionCache.clear();
}
