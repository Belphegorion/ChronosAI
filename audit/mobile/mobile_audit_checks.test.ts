import { describe, it, expect } from 'vitest';
import { getTodayDateKeyInTimeZone } from '@chronosai/shared-types';
import fs from 'node:fs';

describe('ChronosAI Mobile Post-Fix Security & Behavioral Invariants', () => {
  it('uses institute timezone helper instead of UTC drift between 00:00-05:29 IST', () => {
    const istEarlyMorning = new Date('2026-12-10T20:00:00.000Z'); // 2026-12-11 01:30 IST
    const actualInstituteKey = getTodayDateKeyInTimeZone('Asia/Kolkata', istEarlyMorning);
    expect(actualInstituteKey).toBe('2026-12-11');
    for (const file of [
      'apps/mobile/src/screens/CalendarScreen.tsx',
      'apps/mobile/src/screens/LeaveScreen.tsx',
      'apps/mobile/src/screens/TimetableScreen.tsx',
    ]) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/formatUtcDateToKey\s*\(\s*new Date\(\)/);
    }
  });

  it('enforces MAX_ATTACHMENT_BYTES inside attachmentPrep.ts before upload', () => {
    const src = fs.readFileSync('apps/mobile/src/utils/attachmentPrep.ts', 'utf8');
    const matches = src.match(/MAX_ATTACHMENT_BYTES/g) || [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain('assertAttachmentWithinLimit');
  });

  it('uses getClientPlatformHeader instead of hardcoded X-Client-Platform=mobile', () => {
    const src = fs.readFileSync('apps/mobile/src/services/apiClient.ts', 'utf8');
    const occurrences = src.match(/'X-Client-Platform'[:,]\s*'mobile'/g) || [];
    expect(occurrences.length).toBe(0);
    expect(src).toContain('getClientPlatformHeader');
  });

  it('uses resolvePushProvider for EXPO/APNS/FCM mapping instead of hardcoding provider=FCM on iOS', () => {
    const src = fs.readFileSync('apps/mobile/src/services/pushRegistration.ts', 'utf8');
    expect(src).toContain('resolvePushProvider');
    expect(src).toContain("os === 'ios' ? 'APNS' : 'FCM'");
  });

  it('redacts lock-screen push notification payloads in notificationService.ts', () => {
    const src = fs.readFileSync('apps/server/src/services/notificationService.ts', 'utf8');
    expect(src).toContain('buildRedactedLockScreenPushCopy');
    expect(src).not.toContain('notification: {\n                  title: input.title,\n                  body: input.body,');
  });
});
