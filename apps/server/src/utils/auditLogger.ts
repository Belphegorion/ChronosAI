import type { Request } from 'express';
import type { AuditAction } from '@chronosai/shared-types';
import { AuditLog, type IAuditLogDocument } from '../models/AuditLog.js';
import { TenantContext } from '../tenancy/tenantContext.js';

export interface RecordAuditLogParams {
  institutionId?: any;
  userId?: any;
  action: AuditAction;
  resourceType: string;
  resourceId?: string;
  diff?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
  req?: Request;
}

/**
 * Persists an immutable audit log entry scoped to the target institution.
 * Safely handles missing tenant contexts and suppresses non-critical persistence failures.
 */
export async function recordAuditLog(
  params: RecordAuditLogParams
): Promise<IAuditLogDocument | null> {
  try {
    const institutionId =
      params.institutionId ||
      params.req?.user?.institutionId ||
      TenantContext.getTenantId();

    const userId = params.userId || params.req?.user?.userId;

    if (!institutionId || !userId) {
      return null;
    }

    const institutionIdStr = institutionId.toString();

    let ipAddress = params.ipAddress;
    let userAgent = params.userAgent;

    if (params.req) {
      ipAddress =
        ipAddress ||
        (params.req.ip as string) ||
        (params.req.headers['x-forwarded-for'] as string);
      userAgent =
        userAgent || (params.req.headers['user-agent'] as string);
    }

    // Run within TenantContext so tenantScopingPlugin properly sets & validates institutionId
    return await TenantContext.run(institutionIdStr, async () => {
      const log = new AuditLog({
        institutionId: institutionIdStr,
        userId,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId,
        diff: params.diff,
        ipAddress,
        userAgent,
        timestamp: new Date(),
      });

      return await log.save();
    });
  } catch (err) {
    // Non-blocking fail-safe: log warning without interrupting primary request flow
    console.warn('[AuditLogger] Failed to write audit log:', err);
    return null;
  }
}
