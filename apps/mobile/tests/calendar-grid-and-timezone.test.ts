import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { enumerateDateKeys } from '@chronosai/shared-types';
import {
  buildAlignedMonthWeeks,
  buildYearOverviewMonths,
  WEEKDAY_HEADERS,
} from '../src/utils/calendarGrid';

describe('MOB-09, MOB-13 & MOB-21: Calendar Alignment, 12-Month Overview, Timezone Safety & Exam Slots', () => {
  it('aligns month grids to exact Monday-first weekday columns and pads weeks to 7 cells', () => {
    // 2026-12-01 is Tuesday (ISO weekday 2 -> 1 leading blank cell in Mon..Sun row)
    const decKeys = enumerateDateKeys('2026-12-01', '2026-12-31').map((dateKey) => ({
      dateKey,
      isWorkingDay: true,
      classification: 'WORKING_FULL',
    }));
    const weeks = buildAlignedMonthWeeks('2026-12', decKeys);
    expect(WEEKDAY_HEADERS).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weeks.length).toBeGreaterThanOrEqual(5);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0][0]).toBeNull(); // Monday blank
    expect(weeks[0][1]?.dateKey).toBe('2026-12-01'); // Tuesday
  });

  it('summarizes all 12 academic-year months for the year overview', () => {
    const yearDays = enumerateDateKeys('2026-07-01', '2027-06-30').map((dateKey, idx) => ({
      dateKey,
      isWorkingDay: idx % 7 !== 0,
      classification: idx % 7 === 0 ? 'HOLIDAY' : 'WORKING_FULL',
      myLeaveStatus: idx === 5 ? 'APPROVED' : undefined,
    }));
    const months = buildYearOverviewMonths(yearDays);
    expect(months).toHaveLength(12);
    expect(months[0].monthKey).toBe('2026-07');
    expect(months[11].monthKey).toBe('2027-06');
    expect(months[0].leaveDays).toBe(1);
  });

  it('uses institute timezone helpers instead of formatUtcDateToKey(new Date()) and renders examSessions + debounced institute lookup', () => {
    const screensDir = path.resolve(__dirname, '../src/screens');
    for (const file of fs.readdirSync(screensDir)) {
      const txt = fs.readFileSync(path.join(screensDir, file), 'utf8');
      expect(txt).not.toMatch(/formatUtcDateToKey\s*\(\s*new Date\(\)/);
    }

    const ttSrc = fs.readFileSync(path.join(screensDir, 'TimetableScreen.tsx'), 'utf8');
    const loginSrc = fs.readFileSync(path.join(screensDir, 'LoginScreen.tsx'), 'utf8');
    expect(ttSrc).toContain('examSessions');
    expect(loginSrc).toContain('setTimeout');
  });
});
