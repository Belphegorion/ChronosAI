import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { AppVersionPolicy, type AppClientPlatform } from '../models/index.js';

export interface EffectiveVersionPolicy {
  platform: AppClientPlatform;
  minSupportedVersion: string;
  recommendedVersion: string;
  updateUrl?: string;
  message?: string;
}

export const DEFAULT_APP_VERSION_POLICIES: Record<
  Exclude<AppClientPlatform, 'WEB'>,
  EffectiveVersionPolicy
> = {
  ANDROID: {
    platform: 'ANDROID',
    minSupportedVersion: '0.1.0',
    recommendedVersion: '1.0.0',
    message: 'A newer Asquare (A²) Teacher app version is available on Google Play.',
  },
  IOS: {
    platform: 'IOS',
    minSupportedVersion: '0.1.0',
    recommendedVersion: '1.0.0',
    message: 'A newer Asquare (A²) Teacher app version is available on the App Store.',
  },
};

export function parseSemverTuple(raw: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:[-+].*)?$/.exec(raw.trim());
  if (!m) return null;
  const major = Number.parseInt(m[1], 10);
  const minor = Number.parseInt(m[2], 10);
  const patch = m[3] !== undefined ? Number.parseInt(m[3], 10) : 0;
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  return [major, minor, patch];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemverTuple(a);
  const pb = parseSemverTuple(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

function normalizePlatformHeader(raw?: string): AppClientPlatform | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'IOS' || upper === 'IPHONE' || upper === 'IPAD') return 'IOS';
  if (upper === 'ANDROID' || upper === 'MOBILE') return 'ANDROID';
  if (upper === 'WEB') return 'WEB';
  return null;
}

function sanitizeHeaderValue(raw: string): string {
  // HTTP header field-value must contain only visible US-ASCII (0x20..0x7E)
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

const CACHE_TTL_MS = 5000;
let policyCache: {
  expiresAt: number;
  byPlatform: Map<AppClientPlatform, EffectiveVersionPolicy>;
} | null = null;

export function invalidateAppVersionPolicyCache(): void {
  policyCache = null;
}

async function getPoliciesMap(): Promise<Map<AppClientPlatform, EffectiveVersionPolicy>> {
  const now = Date.now();
  if (policyCache && policyCache.expiresAt > now) {
    return policyCache.byPlatform;
  }

  const byPlatform = new Map<AppClientPlatform, EffectiveVersionPolicy>([
    ['ANDROID', { ...DEFAULT_APP_VERSION_POLICIES.ANDROID }],
    ['IOS', { ...DEFAULT_APP_VERSION_POLICIES.IOS }],
  ]);

  if (mongoose.connection.readyState === 1) {
    try {
      const docs = await AppVersionPolicy.find({}).lean();
      for (const doc of docs) {
        byPlatform.set(doc.platform, {
          platform: doc.platform,
          minSupportedVersion: doc.minSupportedVersion,
          recommendedVersion: doc.recommendedVersion,
          updateUrl: doc.updateUrl,
          message: doc.message,
        });
      }
    } catch {
      // Fail open on version check telemetry if DB temporarily unavailable
    }
  }

  policyCache = {
    expiresAt: now + CACHE_TTL_MS,
    byPlatform,
  };
  return byPlatform;
}

export function appVersionCheck() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const rawVersion = req.headers['x-app-version'];
    if (typeof rawVersion !== 'string' || !rawVersion.trim()) {
      next();
      return;
    }

    // Never lock out health probes, OpenAPI docs, or version-policy admin management endpoints
    const reqPath = req.path || req.originalUrl || '';
    if (
      reqPath.startsWith('/health') ||
      reqPath.startsWith('/api/docs') ||
      reqPath.startsWith('/api/v1/docs') ||
      reqPath.startsWith('/api/system/app-versions') ||
      reqPath.startsWith('/api/v1/system/app-versions')
    ) {
      next();
      return;
    }

    const clientVersion = rawVersion.trim();
    if (!parseSemverTuple(clientVersion)) {
      next();
      return;
    }

    const rawPlatform = req.headers['x-client-platform'];
    const platform =
      normalizePlatformHeader(typeof rawPlatform === 'string' ? rawPlatform : undefined) ||
      'ANDROID';

    const policies = await getPoliciesMap();
    const policy = policies.get(platform);
    if (!policy) {
      next();
      return;
    }

    if (compareSemver(clientVersion, policy.minSupportedVersion) < 0) {
      res.setHeader('X-App-Update-Required', 'true');
      res.setHeader('X-App-Min-Version', sanitizeHeaderValue(policy.minSupportedVersion));
      res.setHeader('X-App-Recommended-Version', sanitizeHeaderValue(policy.recommendedVersion));
      if (policy.updateUrl) {
        const safeUrl = sanitizeHeaderValue(policy.updateUrl);
        if (safeUrl) res.setHeader('X-App-Update-Url', safeUrl);
      }
      res.status(426).json({
        type: 'https://asquare.internal/errors/upgrade-required',
        title: 'App Update Required',
        status: 426,
        detail:
          policy.message ||
          `Client version ${clientVersion} is below minimum supported ${policy.minSupportedVersion}.`,
        instance: req.originalUrl,
        platform,
        clientVersion,
        minSupportedVersion: policy.minSupportedVersion,
        recommendedVersion: policy.recommendedVersion,
        updateUrl: policy.updateUrl || null,
      });
      return;
    }

    if (compareSemver(clientVersion, policy.recommendedVersion) < 0) {
      res.setHeader('X-App-Update-Recommended', 'true');
      res.setHeader('X-App-Recommended-Version', sanitizeHeaderValue(policy.recommendedVersion));
      if (policy.updateUrl) {
        const safeUrl = sanitizeHeaderValue(policy.updateUrl);
        if (safeUrl) res.setHeader('X-App-Update-Url', safeUrl);
      }
      if (policy.message) {
        const safeMsg = sanitizeHeaderValue(policy.message);
        if (safeMsg) res.setHeader('X-App-Update-Message', safeMsg);
      }
    }

    next();
  };
}
