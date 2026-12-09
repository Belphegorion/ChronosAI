import { describe, it, expect } from 'vitest';
import {
  addDaysToDateKey,
  cloneDefaultTimeConfig,
  computeSlotTimeWindow,
  CreateLeaveRequestSchema,
  getIsoWeekday,
  getNthWeekdayOfMonth,
  InstitutionLeaveSettingsSchema,
  LeavePolicyConfigSchema,
  LoginRequestSchema,
  resolveHalfDaySplitSlot,
  UpsertLeavePoliciesRequestSchema,
} from '../src/index.js';

describe('@chronosai/shared-types Leave, Slot Window & Mobile Auth Schemas', () => {
  it('computes slot clock windows accounting for breaks accurately', () => {
    const tc = cloneDefaultTimeConfig(); // 09:00, 60m, 7 slots, lunch 60m afterSlot 4
    expect(computeSlotTimeWindow(tc, 0, 1).rangeLabel).toBe('09:00-10:00');
    expect(computeSlotTimeWindow(tc, 3, 1).rangeLabel).toBe('12:00-13:00');
    // Slot 4 begins after 60m lunch recess at 14:00
    expect(computeSlotTimeWindow(tc, 4, 2).rangeLabel).toBe('14:00-16:00');
  });

  it('resolves half-day split slot from explicit override, lunch break label, or longest break', () => {
    const tc = cloneDefaultTimeConfig();
    expect(resolveHalfDaySplitSlot(tc)).toBe(4);
    expect(resolveHalfDaySplitSlot(tc, 3)).toBe(3);

    const noBreakTc = { slotsPerDay: 7, breaks: [] };
    expect(resolveHalfDaySplitSlot(noBreakTc)).toBe(4);
  });

  it('handles deterministic UTC dateKeys math across boundaries', () => {
    expect(addDaysToDateKey('2026-11-12', 4)).toBe('2026-11-16');
    expect(getIsoWeekday('2026-11-14')).toBe(6); // Saturday
    expect(getNthWeekdayOfMonth('2026-11-14')).toBe(2); // 2nd Saturday
  });

  it('validates LeavePolicyConfig and InstitutionLeaveSettings defaults cleanly', () => {
    const settings = InstitutionLeaveSettingsSchema.parse({});
    expect(settings.enabled).toBe(true);
    expect(settings.hodLeaveApproverRole).toBe('ADMIN');
    expect(settings.multiTierThresholdDays).toBe(5);

    const policy = LeavePolicyConfigSchema.parse({
      code: 'cl',
      name: 'Casual Leave',
      sandwichMode: 'NONE',
      multiTierThresholdDaysOverride: 3,
    });
    expect(policy.code).toBe('CL');
    expect(policy.multiTierThresholdDaysOverride).toBe(3);
  });

  it('validates LoginRequestSchema optional institutionCode and mobile metadata', () => {
    const parsed = LoginRequestSchema.parse({
      email: 'Faculty@College.edu',
      password: 'PassWord@123!',
      institutionCode: 'sistec',
      deviceId: 'dev-uuid-1234',
      platform: 'android',
    });
    expect(parsed.institutionCode).toBe('SISTEC');
    expect(parsed.platform).toBe('android');
  });

  it('validates UpsertLeavePoliciesRequestSchema and CreateLeaveRequestSchema', () => {
    const req = CreateLeaveRequestSchema.parse({
      leaveCode: 'dl',
      fromDateKey: '2026-11-18',
      toDateKey: '2026-11-18',
      durationMode: 'PERIOD_WISE',
      periodSelections: [{ dateKey: '2026-11-18', periods: [4, 5] }],
      reason: 'Attending AICTE curriculum workshop.',
    });
    expect(req.leaveCode).toBe('DL');
    expect(req.attachmentIds).toEqual([]);

    expect(() =>
      UpsertLeavePoliciesRequestSchema.parse({
        policies: [],
      })
    ).toThrow();
  });
});
