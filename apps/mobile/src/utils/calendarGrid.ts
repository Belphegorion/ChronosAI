import { getIsoWeekday } from '@chronosai/shared-types';

export interface CalendarDaySummary {
  dateKey: string;
  isWorkingDay: boolean;
  classification: string;
  badgeCode?: string;
  myLeaveStatus?: string;
  myLeaveCode?: string;
  events?: any[];
}

export interface MonthOverviewSummary {
  monthKey: string;
  label: string;
  totalDays: number;
  workingDays: number;
  holidayDays: number;
  leaveDays: number;
}

export const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/**
 * Aligns days of a YYYY-MM month onto a 7-column Monday-first grid (chunks of 7 cells),
 * inserting leading null cells so day 01 lands in its exact weekday column.
 */
export function buildAlignedMonthWeeks<T extends { dateKey: string }>(
  monthKey: string,
  days: T[]
): Array<Array<T | null>> {
  const monthDays = days
    .filter((d) => String(d.dateKey).startsWith(monthKey))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  if (monthDays.length === 0) return [];

  const firstWeekday = getIsoWeekday(`${monthKey}-01`); // 1=Mon..7=Sun
  const leadingBlanks = firstWeekday - 1;
  const cells: Array<T | null> = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...monthDays,
  ];
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  const weeks: Array<Array<T | null>> = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

/**
 * Builds 12-month overview summaries from the loaded calendar days (or academic year range).
 */
export function buildYearOverviewMonths(days: CalendarDaySummary[]): MonthOverviewSummary[] {
  const byMonth = new Map<string, CalendarDaySummary[]>();
  for (const d of days) {
    const mk = String(d.dateKey).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mk)) continue;
    const arr = byMonth.get(mk) || [];
    arr.push(d);
    byMonth.set(mk, arr);
  }

  return Array.from(byMonth.keys())
    .sort()
    .map((mk) => {
      const mDays = byMonth.get(mk)!;
      return {
        monthKey: mk,
        label: formatMonthLabel(mk),
        totalDays: mDays.length,
        workingDays: mDays.filter((d) => d.isWorkingDay).length,
        holidayDays: mDays.filter(
          (d) => !d.isWorkingDay && ['HOLIDAY', 'VACATION'].includes(d.classification)
        ).length,
        leaveDays: mDays.filter((d) => d.myLeaveStatus === 'APPROVED').length,
      };
    });
}
