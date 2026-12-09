import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { logger } from '../utils/logger.js';

let listenersAttached = false;
let intentionalDisconnect = false;

export interface DatabasePoolOptions {
  maxPoolSize?: number;
  minPoolSize?: number;
  serverSelectionTimeoutMS?: number;
  socketTimeoutMS?: number;
  connectTimeoutMS?: number;
  heartbeatFrequencyMS?: number;
  maxIdleTimeMS?: number;
}

export function resolvePoolOptions(config: Pick<EnvConfig, 'NODE_ENV'>, overrides: DatabasePoolOptions = {}) {
  const isProd = config.NODE_ENV === 'production';
  const isTest = config.NODE_ENV === 'test';

  return {
    maxPoolSize: overrides.maxPoolSize ?? (isProd ? 25 : isTest ? 10 : 15),
    minPoolSize: overrides.minPoolSize ?? (isProd ? 5 : isTest ? 1 : 2),
    serverSelectionTimeoutMS: overrides.serverSelectionTimeoutMS ?? 5000,
    socketTimeoutMS: overrides.socketTimeoutMS ?? 45000,
    connectTimeoutMS: overrides.connectTimeoutMS ?? 10000,
    heartbeatFrequencyMS: overrides.heartbeatFrequencyMS ?? 10000,
    maxIdleTimeMS: overrides.maxIdleTimeMS ?? 60000,
    retryWrites: true,
    retryReads: true,
    autoIndex: !isProd,
  };
}

export async function connectDatabase(
  uri: string,
  config: Pick<EnvConfig, 'NODE_ENV'> = { NODE_ENV: 'development' },
  overrides: DatabasePoolOptions = {}
): Promise<typeof mongoose> {
  if (!listenersAttached) {
    listenersAttached = true;
    mongoose.connection.on('error', (err) => {
      logger.error('MongoDB connection error', { data: { error: err?.message || String(err) } });
    });
    mongoose.connection.on('disconnected', () => {
      if (!intentionalDisconnect && config.NODE_ENV !== 'test') {
        logger.warn('MongoDB connection lost; awaiting automatic reconnect.');
      }
    });
    mongoose.connection.on('reconnected', () => {
      logger.info('MongoDB connection re-established.');
    });
  }

  intentionalDisconnect = false;
  const poolOptions = resolvePoolOptions(config, overrides);
  return mongoose.connect(uri, poolOptions);
}

export async function disconnectDatabase(): Promise<void> {
  intentionalDisconnect = true;
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function pingDatabase(): Promise<{ ok: boolean; latencyMs: number; readyState: number }> {
  const readyState = mongoose.connection.readyState;
  if (readyState !== 1 || !mongoose.connection.db) {
    return { ok: false, latencyMs: -1, readyState };
  }
  const start = Date.now();
  try {
    await mongoose.connection.db.admin().ping();
    return { ok: true, latencyMs: Date.now() - start, readyState };
  } catch {
    return { ok: false, latencyMs: Date.now() - start, readyState };
  }
}
