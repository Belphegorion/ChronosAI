import { TenantContext } from '../tenancy/tenantContext.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'refreshtoken',
  'token',
  'accesstoken',
  'jwt',
  'authorization',
  'cookie',
  'jwt_secret',
  'jwt_access_secret',
  'jwt_refresh_secret',
  'secret',
]);

/**
 * Recursively redacts sensitive keys from log metadata to prevent secret leakage.
 */
export function sanitizeLogData(data: any): any {
  if (data === null || data === undefined) return data;
  if (typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    return data.map(sanitizeLogData);
  }

  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object') {
      sanitized[key] = sanitizeLogData(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

export function formatLogPrefix(requestId?: string, institutionId?: string): string {
  const reqId = requestId || 'SYS';
  const tenantId = institutionId || TenantContext.getTenantId() || 'ANONYMOUS';
  return `[${reqId}] [${tenantId}]`;
}

export const logger = {
  info(message: string, meta?: { requestId?: string; institutionId?: string; data?: any }) {
    const prefix = formatLogPrefix(meta?.requestId, meta?.institutionId);
    if (meta?.data !== undefined) {
      console.log(`${prefix} ${message}`, sanitizeLogData(meta.data));
    } else {
      console.log(`${prefix} ${message}`);
    }
  },
  warn(message: string, meta?: { requestId?: string; institutionId?: string; data?: any }) {
    const prefix = formatLogPrefix(meta?.requestId, meta?.institutionId);
    if (meta?.data !== undefined) {
      console.warn(`${prefix} ${message}`, sanitizeLogData(meta.data));
    } else {
      console.warn(`${prefix} ${message}`);
    }
  },
  error(message: string, meta?: { requestId?: string; institutionId?: string; error?: any; data?: any }) {
    const prefix = formatLogPrefix(meta?.requestId, meta?.institutionId);
    console.error(
      `${prefix} ${message}`,
      meta?.error ? (meta.error.message || meta.error) : '',
      meta?.data ? sanitizeLogData(meta.data) : ''
    );
  },
};
