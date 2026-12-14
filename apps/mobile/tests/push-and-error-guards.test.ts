import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (o: any) => o.ios ?? o.default },
}));
vi.mock('expo-crypto', () => ({
  randomUUID: () => crypto.randomUUID(),
  getRandomBytesAsync: async (n: number) => new Uint8Array(crypto.randomBytes(n)),
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-device', () => ({ isDevice: false, modelName: 'iPhone' }));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getExpoPushTokenAsync: vi.fn(),
  getDevicePushTokenAsync: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  AndroidImportance: { HIGH: 4, MAX: 5 },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 1,
}));
vi.mock('expo-local-authentication', () => ({
  hasHardwareAsync: vi.fn(),
  isEnrolledAsync: vi.fn(),
  authenticateAsync: vi.fn(),
}));

import { resolvePushProvider } from '../src/services/pushRegistration';

describe('MOB-04 & MOB-11: Mobile Push Provider Mapping & Async UI Error Guards', () => {
  it('maps Expo tokens to EXPO and raw iOS tokens to APNS instead of FCM', () => {
    expect(resolvePushProvider('ios', 'ExponentPushToken[xyz123]')).toBe('EXPO');
    expect(
      resolvePushProvider(
        'ios',
        '0000111122223333444455556666777788889999aaaabbbbccccddddeeeeffff'
      )
    ).toBe('APNS');
    expect(resolvePushProvider('android', 'fcm-android-token-xyz')).toBe('FCM');
  });

  it('wraps UI async handlers with try/catch error banners and sends auth on logout', () => {
    const leaveSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/LeaveScreen.tsx'),
      'utf8'
    );
    const calSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/CalendarScreen.tsx'),
      'utf8'
    );
    const alertsSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/AlertsProfileScreen.tsx'),
      'utf8'
    );
    const ctxSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/context/MobileSessionContext.tsx'),
      'utf8'
    );

    expect(leaveSrc).toContain('setActionError');
    expect(calSrc).toContain('setIcsError');
    expect(alertsSrc).toContain('setActionError');
    expect(ctxSrc).toContain('savePendingLogoutRevocation');
    expect(ctxSrc).not.toMatch(/\/api\/v1\/auth\/logout'[\s\S]{0,120}skipAuth:\s*true/);
  });
});
