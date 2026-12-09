import { TenantContext } from '../tenancy/tenantContext.js';

const SENSITIVE_EXACT_KEYS = new Set([
  'password',
  'passwordhash',
  'refreshtoken',
  'rawrefreshtoken',
  'token',
  'tokenhash',
  'accesstoken',
  'jwt',
  'authorization',
  'cookie',
  'cookies',
  'jwt_secret',
  'jwt_access_secret',
  'jwt_refresh_secret',
  'secret',
  'temppassword',
  'temppasswordhash',
  'invitetoken',
  'invitetokenhash',
  'apikey',
]);

export function sanitizeLogString(raw: string): string {
  return raw.replace(/(\/calendar\/feed\/teacher\/)([^/?#\s]+)(\.ics)/gi, '$1[REDACTED]$3');
}

export function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SENSITIVE_EXACT_KEYS.has(lower)) return true;
  if (lower.includes('password') || lower.includes('secret')) return true;
  if (lower.endsWith('token') || lower.endsWith('tokenhash')) return true;
  return false;
}

/**
 * Recursively redacts sensitive keys from log metadata to prevent secret leakage.
 */
export function sanitizeLogData(data: any): any {
  if (data === null || data === undefined) return data;
  if (typeof data === 'string') return sanitizeLogString(data);
  if (typeof data !== 'object') return data;
  if (Array.isArray(data)) {
    return data.map(sanitizeLogData);
  }

  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (isSensitiveKey(key)) {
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
    const cleanMsg = sanitizeLogString(message);
    if (meta?.data !== undefined) {
      console.log(`${prefix} ${cleanMsg}`, sanitizeLogData(meta.data));
    } else {
      console.log(`${prefix} ${cleanMsg}`);
    }
  },
  warn(message: string, meta?: { requestId?: string; institutionId?: string; data?: any }) {
    const prefix = formatLogPrefix(meta?.requestId, meta?.institutionId);
    const cleanMsg = sanitizeLogString(message);
    if (meta?.data !== undefined) {
      console.warn(`${prefix} ${cleanMsg}`, sanitizeLogData(meta.data));
    } else {
      console.warn(`${prefix} ${cleanMsg}`);
    }
  },
  error(message: string, meta?: { requestId?: string; institutionId?: string; error?: any; data?: any }) {
    const prefix = formatLogPrefix(meta?.requestId, meta?.institutionId);
    const cleanMsg = sanitizeLogString(message);
    const errOut = meta?.error ? sanitizeLogString(String(meta.error.message || meta.error)) : '';
    console.error(
      `${prefix} ${cleanMsg}`,
      errOut,
      meta?.data ? sanitizeLogData(meta.data) : ''
    );
  },
};
