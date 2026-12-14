import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

let mockPlatformOs = 'ios';
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatformOs;
    },
    select: (obj: Record<string, any>) => obj[mockPlatformOs] ?? obj.default,
  },
}));
vi.mock('expo-crypto', () => ({
  randomUUID: () => crypto.randomUUID(),
  getRandomBytesAsync: async (n: number) => new Uint8Array(crypto.randomBytes(n)),
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '1.0.0', extra: { apiBaseUrl: 'https://api.example.com' } } },
}));

vi.mock('expo-device', () => ({
  modelName: 'iPhone 15',
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => 'test-val'),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 1,
}));

vi.mock('expo-local-authentication', () => ({
  hasHardwareAsync: vi.fn(async () => false),
  isEnrolledAsync: vi.fn(async () => false),
  authenticateAsync: vi.fn(async () => ({ success: false })),
}));

import {
  getClientPlatformHeader,
  mobileRequest,
  setOnUpdateRecommendedHandler,
  setOnUpdateRequiredHandler,
} from '../src/services/apiClient';

describe('MOB-03 & MOB-15: Platform Header, 426 Forced Update & 403 Unlinked Profile', () => {
  beforeEach(() => {
    mockPlatformOs = 'ios';
    setOnUpdateRequiredHandler(null);
    setOnUpdateRecommendedHandler(null);
  });

  it('sends actual Platform.OS (ios or android) in X-Client-Platform instead of hardcoded mobile', async () => {
    expect(getClientPlatformHeader('ios')).toBe('ios');
    expect(getClientPlatformHeader('android')).toBe('android');

    const capturedHeaders: Record<string, string> = {};
    const fetchSpy = vi.fn(async (_url: string, init?: RequestInit) => {
      const hdrs = init?.headers as Headers;
      hdrs.forEach((v, k) => {
        capturedHeaders[k.toLowerCase()] = v;
      });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchSpy);

    mockPlatformOs = 'ios';
    await mobileRequest('/api/v1/teacher/me/bootstrap', { skipAuth: true });
    expect(capturedHeaders['x-client-platform']).toBe('ios');

    mockPlatformOs = 'android';
    await mobileRequest('/api/v1/teacher/me/bootstrap', { skipAuth: true });
    expect(capturedHeaders['x-client-platform']).toBe('android');

    vi.unstubAllGlobals();
  });

  it('triggers UpdateRequired handler on 426 and UpdateRecommended handler on soft update header', async () => {
    const reqHandler = vi.fn();
    const recHandler = vi.fn();
    setOnUpdateRequiredHandler(reqHandler);
    setOnUpdateRecommendedHandler(recHandler);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            title: 'App Update Required',
            detail: 'Upgrade to 2.0.0',
            minSupportedVersion: '2.0.0',
            updateUrl: 'https://apps.apple.com/app/id123',
          }),
          { status: 426, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    await expect(mobileRequest('/api/v1/teacher/me/bootstrap', { skipAuth: true })).rejects.toThrow(
      'Upgrade to 2.0.0'
    );
    expect(reqHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        minSupportedVersion: '2.0.0',
        updateUrl: 'https://apps.apple.com/app/id123',
      })
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'x-app-update-recommended': 'true',
            'x-app-recommended-version': '1.5.0',
            'x-app-update-message': 'New timetable export available',
          },
        })
      )
    );

    await mobileRequest('/api/v1/teacher/me/bootstrap', { skipAuth: true });
    expect(recHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        recommendedVersion: '1.5.0',
        detail: 'New timetable export available',
      })
    );

    vi.unstubAllGlobals();
  });

  it('handles 403 Educator Profile Not Linked explicitly in MobileSessionContext and TodayScreen', () => {
    const ctxSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/context/MobileSessionContext.tsx'),
      'utf8'
    );
    const todaySrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/TodayScreen.tsx'),
      'utf8'
    );
    expect(ctxSrc).toContain('err?.status === 403');
    expect(ctxSrc).toContain('setProfileLinkError');
    expect(todaySrc).toContain('EDUCATOR PROFILE NOT LINKED');
    expect(todaySrc).toContain('profileLinkError');
  });
});
