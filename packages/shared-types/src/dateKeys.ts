/**
 * Deterministic UTC-midnight Date <-> YYYY-MM-DD key utilities shared across server, web, and mobile.
 * Eliminates DST and local timezone off-by-one drift across calendar and leave calculations.
 */

export function parseDateKeyToUtcDate(dateKey: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) {
    throw new Error(`Invalid dateKey '${dateKey}'. Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new Error(`Non-existent calendar date '${dateKey}'.`);
  }
  return dt;
}

export function formatUtcDateToKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKeyToUtcDate(dateKey);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcDateToKey(dt);
}

/**
 * Returns ISO weekday 1 (Monday) .. 7 (Sunday) for a YYYY-MM-DD key.
 */
export function getIsoWeekday(dateKey: string): number {
  const dt = parseDateKeyToUtcDate(dateKey);
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 7 : jsDay;
}

/**
 * Returns 1-based occurrence of this weekday within its calendar month (1..5).
 * E.g. 2nd Saturday of the month returns 2.
 */
export function getNthWeekdayOfMonth(dateKey: string): number {
  const dt = parseDateKeyToUtcDate(dateKey);
  const dayOfMonth = dt.getUTCDate();
  return Math.floor((dayOfMonth - 1) / 7) + 1;
}

/**
 * Returns ISO 8601 week number (1..53).
 */
export function getIsoWeekNumber(dateKey: string): number {
  const dt = parseDateKeyToUtcDate(dateKey);
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function daysBetweenDateKeys(startDateKey: string, endDateKey: string): number {
  const a = parseDateKeyToUtcDate(startDateKey).getTime();
  const b = parseDateKeyToUtcDate(endDateKey).getTime();
  return Math.round((b - a) / 86400000);
}

export function enumerateDateKeys(startDateKey: string, endDateKey: string): string[] {
  const total = daysBetweenDateKeys(startDateKey, endDateKey);
  if (total < 0) return [];
  const res: string[] = [];
  const cursor = parseDateKeyToUtcDate(startDateKey);
  for (let i = 0; i <= total; i++) {
    res.push(formatUtcDateToKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return res;
}

/**
 * Formats today's YYYY-MM-DD key evaluated inside an IANA timezone (e.g. 'Asia/Kolkata').
 * Falls back safely to UTC if Intl rejects an unrecognized zone string.
 */
export function getTodayDateKeyInTimeZone(timeZone = 'Asia/Kolkata', now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) {
      return `${y}-${m}-${d}`;
    }
  } catch {
    // Fallback to UTC
  }
  return formatUtcDateToKey(now);
}

export function getMinutesOfDayInTimeZone(timeZone = 'Asia/Kolkata', now = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return (h % 24) * 60 + m;
  } catch {
    return now.getUTCHours() * 60 + now.getUTCMinutes();
  }
}
