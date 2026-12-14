import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

vi.mock('react-native', () => ({
  Platform: { OS: 'android', select: (o: any) => o.android ?? o.default },
  I18nManager: { isRTL: false },
}));
vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0', extra: { apiBaseUrl: 'https://api.example.com' } } },
}));
vi.mock('expo-device', () => ({ modelName: 'Pixel 7' }));
vi.mock('expo-localization', () => ({
  getLocales: () => [{ languageCode: 'en', textDirection: 'ltr' }],
}));
vi.mock('expo-crypto', () => ({
  randomUUID: () => crypto.randomUUID(),
  getRandomBytesAsync: async (n: number) => new Uint8Array(crypto.randomBytes(n)),
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (k: string) =>
    k === 'chronosai_access_token'
      ? 'mock-access'
      : k === 'chronosai_refresh_token'
        ? 'mock-refresh'
        : 'mock-device-id-1234'
  ),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 1,
}));
vi.mock('expo-local-authentication', () => ({
  hasHardwareAsync: vi.fn(async () => false),
  isEnrolledAsync: vi.fn(async () => false),
  authenticateAsync: vi.fn(async () => ({ success: false })),
}));

import { clearApiEtagCache, mobileRequest } from '../src/services/apiClient';
import { sanitizeTelemetryContext } from '../src/services/securityHardening';
import { t } from '../src/i18n/strings';

describe('MOB-18, MOB-20 & CI/Maestro: ETag Caching, Resilience, CSPRNG, i18n, FlatList & CI', () => {
  beforeEach(() => {
    clearApiEtagCache();
    vi.unstubAllGlobals();
  });

  it('caches GET responses by ETag and sends If-None-Match to reuse body on 304 Not Modified', async () => {
    let callCount = 0;
    let secondRequestIfNoneMatch: string | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        callCount += 1;
        const hdrs = init?.headers as Headers;
        if (callCount === 1) {
          return new Response(JSON.stringify({ data: { version: 42 } }), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              ETag: 'W/"teacher-42"',
            },
          });
        }
        secondRequestIfNoneMatch = hdrs.get('if-none-match');
        return new Response(null, { status: 304 });
      })
    );

    const first = await mobileRequest<{ data: { version: number } }>('/api/v1/teacher/me/bootstrap');
    expect(first.data.version).toBe(42);

    const second = await mobileRequest<{ data: { version: number } }>('/api/v1/teacher/me/bootstrap');
    expect(secondRequestIfNoneMatch).toBe('W/"teacher-42"');
    expect(second.data.version).toBe(42);
  });

  it('redacts sensitive secrets from crash telemetry and translates externalized i18n strings', () => {
    const clean = sanitizeTelemetryContext({
      accessToken: 'jwt-secret',
      reason: 'Private medical condition',
      note: 'Auth header Bearer abc.def.ghi failed',
    });
    expect(clean.accessToken).toBe('[REDACTED]');
    expect(clean.reason).toBe('[REDACTED]');
    expect(clean.note).toBe('Auth header Bearer [REDACTED] failed');

    expect(t('tab.alertsCount', { count: 3 }, 'en')).toBe('Alerts (3)');
    expect(t('tab.alertsCount', { count: 3 }, 'hi')).toBe('सूचनाएं (3)');
  });

  it('enforces FlatList virtualization, ErrorBoundary, zero Math.random, screen capture privacy, Maestro suite & CI', () => {
    const srcRoot = path.resolve(__dirname, '../src');
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const full = path.join(dir, e.name);
        return e.isDirectory() ? walk(full) : e.name.endsWith('.ts') || e.name.endsWith('.tsx') ? [full] : [];
      });
    for (const file of walk(srcRoot)) {
      const txt = fs.readFileSync(file, 'utf8');
      expect(txt, file).not.toContain('Math.random(');
    }

    for (const screen of ['TodayScreen.tsx', 'TimetableScreen.tsx', 'LeaveScreen.tsx', 'AlertsProfileScreen.tsx']) {
      expect(fs.readFileSync(path.join(srcRoot, 'screens', screen), 'utf8')).toContain('FlatList');
    }
    expect(fs.readFileSync(path.join(srcRoot, 'App.tsx'), 'utf8')).toContain('ErrorBoundary');
    expect(fs.readFileSync(path.join(srcRoot, 'screens/LeaveScreen.tsx'), 'utf8')).toContain(
      'preventScreenCaptureAsync'
    );

    const maestroDir = path.resolve(__dirname, '../e2e/maestro');
    const yamlFiles = fs.readdirSync(maestroDir).filter((f) => f.endsWith('.yaml'));
    expect(yamlFiles.length).toBeGreaterThanOrEqual(8);

    const ciYml = fs.readFileSync(path.resolve(__dirname, '../../../.github/workflows/ci.yml'), 'utf8');
    expect(ciYml).toContain('mobile-quality-and-bundle');
    expect(ciYml).toContain('mobile-ios-prebuild-smoke');
    expect(ciYml).toContain('expo export');
    expect(ciYml).toContain('maestro test');
  });
});
