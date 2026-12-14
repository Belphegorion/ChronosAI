import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (o: any) => o.ios ?? o.default },
  Linking: {
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
    getInitialURL: vi.fn(async () => null),
  },
}));
vi.mock('expo-crypto', () => ({
  randomUUID: () => crypto.randomUUID(),
  getRandomBytesAsync: async (n: number) => new Uint8Array(crypto.randomBytes(n)),
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-device', () => ({ isDevice: false, modelName: 'iPhone' }));
vi.mock('expo-print', () => ({ printToFileAsync: vi.fn(async () => ({ uri: 'file:///tt.pdf' })) }));
vi.mock('expo-sharing', () => ({
  isAvailableAsync: vi.fn(async () => true),
  shareAsync: vi.fn(async () => undefined),
}));
vi.mock('expo-notifications', () => ({
  setNotificationHandler: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getExpoPushTokenAsync: vi.fn(),
  getDevicePushTokenAsync: vi.fn(),
  setNotificationChannelAsync: vi.fn(),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: vi.fn() })),
  getLastNotificationResponseAsync: vi.fn(async () => null),
  addPushTokenListener: vi.fn(() => ({ remove: vi.fn() })),
  AndroidImportance: { HIGH: 4, MAX: 5 },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 1,
}));
vi.mock('expo-local-authentication', () => ({
  hasHardwareAsync: vi.fn(),
  isEnrolledAsync: vi.fn(),
  authenticateAsync: vi.fn(),
}));

import { buildTimetablePdfHtml } from '../src/utils/timetablePdf';
import { parseNotificationDeepLink } from '../src/services/pushRegistration';

describe('MOB-10: Missing Functional Flows (PDF Export, Deep Links, Period Leave, Camera, Substitutions, Password & Legal)', () => {
  it('builds escaped timetable PDF HTML with institutional logo and no-logo fallback', () => {
    const withLogo = buildTimetablePdfHtml({
      institutionName: 'SISTec <Campus>',
      institutionCode: 'SISTEC',
      logoUrl: 'https://cdn.example.com/logo.png',
      teacherName: 'Prof. Ananya',
      weekStart: '2026-12-07',
      timeConfig: { dayStart: '09:00', slotMinutes: 60, breaks: [] },
      days: [
        {
          dateKey: '2026-12-07',
          classification: 'WORKING_FULL',
          sessions: [
            {
              slot: 0,
              duration: 1,
              courseCode: 'CS101',
              courseName: 'Algorithms',
              venueCode: 'LH-1',
              cohortCode: 'CSE-A',
              coverageStatus: 'NORMAL',
            },
          ],
          examSessions: [],
        },
      ],
    });
    expect(withLogo).toContain('<img src="https://cdn.example.com/logo.png"');
    expect(withLogo).toContain('SISTec &lt;Campus&gt;');
    expect(withLogo).toContain('CS101');

    const noLogo = buildTimetablePdfHtml({
      institutionName: 'Chronos Demo',
      logoUrl: null,
      weekStart: '2026-12-07',
      timeConfig: { dayStart: '09:00', slotMinutes: 60, breaks: [] },
      days: [],
    });
    expect(noLogo).not.toContain('<img ');
    expect(noLogo).toContain('>C</div>');
  });

  it('parses notification and URL deep links accurately across tabs', () => {
    expect(parseNotificationDeepLink('/app/teacher?tab=leave')).toEqual({
      tab: 'leave',
      dateKey: undefined,
    });
    expect(parseNotificationDeepLink('/app/teacher?tab=timetable&date=2026-12-11')).toEqual({
      tab: 'timetable',
      dateKey: '2026-12-11',
    });
    expect(parseNotificationDeepLink('/app/leaves')).toEqual({
      tab: 'leave',
      dateKey: undefined,
    });
    expect(parseNotificationDeepLink('chronosai://calendar')).toEqual({
      tab: 'calendar',
      dateKey: undefined,
    });
  });

  it('wires PERIOD_WISE, camera capture, substitutions, forgot/change password, push listeners, notif prefs & legal links', () => {
    const leaveSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/LeaveScreen.tsx'),
      'utf8'
    );
    const ttSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/TimetableScreen.tsx'),
      'utf8'
    );
    const loginSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/LoginScreen.tsx'),
      'utf8'
    );
    const alertsSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/screens/AlertsProfileScreen.tsx'),
      'utf8'
    );
    const pushSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/services/pushRegistration.ts'),
      'utf8'
    );

    expect(leaveSrc).toContain('PERIOD_WISE');
    expect(leaveSrc).toContain('periodSelections');
    expect(leaveSrc).toContain('effectiveToDateKey');
    expect(leaveSrc).toContain('slotsPerDay');
    expect(leaveSrc).toContain('launchCameraAsync');
    expect(ttSrc).toContain('/api/v1/teacher/me/substitutions');
    expect(ttSrc).toContain('exportTimetablePdfAndShare');
    expect(ttSrc).toContain('focusDateKey');
    expect(ttSrc).toContain('profileLinkError');
    expect(loginSrc).toContain('/api/v1/auth/forgot-password');
    expect(loginSrc).toContain('/api/v1/auth/reset-password');
    expect(alertsSrc).toContain('/api/v1/auth/change-password');
    expect(alertsSrc).toContain('deleteBusy');
    expect(alertsSrc).toContain('NOTIFICATION PREFERENCES');
    expect(alertsSrc).toContain('Sign Out Other Devices');
    expect(alertsSrc).toContain('Privacy Policy');
    expect(pushSrc).toContain('addNotificationResponseReceivedListener');
    expect(pushSrc).toContain('getLastNotificationResponseAsync');
    expect(pushSrc).toContain('addPushTokenListener');
  });
});
