import { CalendarEvent } from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import type { CalendarEventType } from '@chronosai/shared-types';

export type HolidayPackCode =
  | 'IN_NATIONAL'
  | 'IN_MP'
  | 'IN_MH'
  | 'IN_KA'
  | 'US_FEDERAL'
  | 'UK_BANK';

export interface HolidayPackMeta {
  code: HolidayPackCode;
  label: string;
  country: string;
  description: string;
}

export interface HolidaySuggestionCandidate {
  key: string;
  title: string;
  type: CalendarEventType;
  startDateKey: string;
  endDateKey: string;
  isLunarTentative: boolean;
  description?: string;
  packCode: HolidayPackCode;
  alreadyExists: boolean;
  confirmationStatus: 'PENDING_REVIEW';
  source: 'SUGGESTED';
}

interface RawPackHoliday {
  title: string;
  month: number; // 1-12
  day: number; // 1-31
  type: CalendarEventType;
  isLunarTentative?: boolean;
  description?: string;
  yearMap?: Record<number, { start: string; end?: string }>;
}

export const SUPPORTED_HOLIDAY_PACKS: HolidayPackMeta[] = [
  {
    code: 'IN_NATIONAL',
    label: 'India National & Gazetted Holidays',
    country: 'IN',
    description: 'Republic Day, Independence Day, Gandhi Jayanti, and major Indian gazetted holidays (2025-2028)',
  },
  {
    code: 'IN_MP',
    label: 'India + Madhya Pradesh State Pack',
    country: 'IN',
    description: 'India National holidays plus Madhya Pradesh state academic holidays',
  },
  {
    code: 'IN_MH',
    label: 'India + Maharashtra State Pack',
    country: 'IN',
    description: 'India National holidays plus Maharashtra Day and Ganesh Chaturthi',
  },
  {
    code: 'IN_KA',
    label: 'India + Karnataka State Pack',
    country: 'IN',
    description: 'India National holidays plus Karnataka Rajyotsava and Ugadi',
  },
  {
    code: 'US_FEDERAL',
    label: 'United States Federal Academic Pack',
    country: 'US',
    description: 'US Federal holidays observed by higher education institutions',
  },
  {
    code: 'UK_BANK',
    label: 'United Kingdom Bank Holidays (England & Wales)',
    country: 'UK',
    description: 'UK statutory bank holidays',
  },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function nthWeekdayDateKey(year: number, month: number, isoWeekday: number, nth: number): string {
  if (nth === -1) {
    const lastDay = new Date(Date.UTC(year, month, 0));
    const lastDate = lastDay.getUTCDate();
    for (let d = lastDate; d >= 1; d--) {
      const dt = new Date(Date.UTC(year, month - 1, d));
      const wd = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay();
      if (wd === isoWeekday) {
        return `${year}-${pad2(month)}-${pad2(d)}`;
      }
    }
  }
  let count = 0;
  for (let d = 1; d <= 31; d++) {
    const dt = new Date(Date.UTC(year, month - 1, d));
    if (dt.getUTCMonth() + 1 !== month) break;
    const wd = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay();
    if (wd === isoWeekday) {
      count += 1;
      if (count === nth) {
        return `${year}-${pad2(month)}-${pad2(d)}`;
      }
    }
  }
  return `${year}-${pad2(month)}-01`;
}

// Curated offline dataset for fixed & variable 2025-2028 dates (lunar dates marked tentative)
const IN_BASE_HOLIDAYS: RawPackHoliday[] = [
  { title: "New Year's Day", month: 1, day: 1, type: 'RESTRICTED_HOLIDAY' },
  {
    title: 'Makar Sankranti / Pongal',
    month: 1,
    day: 14,
    type: 'RESTRICTED_HOLIDAY',
    yearMap: {
      2025: { start: '2025-01-14' },
      2026: { start: '2026-01-14' },
      2027: { start: '2027-01-15' },
      2028: { start: '2028-01-15' },
    },
  },
  { title: 'Republic Day', month: 1, day: 26, type: 'HOLIDAY', description: 'Gazetted National Holiday' },
  {
    title: 'Maha Shivaratri',
    month: 2,
    day: 15,
    type: 'HOLIDAY',
    isLunarTentative: true,
    description: 'Tentative lunar date - verify with regional gazette',
    yearMap: {
      2025: { start: '2025-02-26' },
      2026: { start: '2026-02-15' },
      2027: { start: '2027-03-06' },
      2028: { start: '2028-02-23' },
    },
  },
  {
    title: 'Holi (Dhulandi)',
    month: 3,
    day: 4,
    type: 'HOLIDAY',
    isLunarTentative: true,
    description: 'Tentative lunar date - verify with regional gazette',
    yearMap: {
      2025: { start: '2025-03-14' },
      2026: { start: '2026-03-04' },
      2027: { start: '2027-03-22' },
      2028: { start: '2028-03-11' },
    },
  },
  {
    title: 'Id-ul-Fitr (Eid)',
    month: 3,
    day: 21,
    type: 'HOLIDAY',
    isLunarTentative: true,
    description: 'Tentative lunar crescent sighting - verify locally',
    yearMap: {
      2025: { start: '2025-03-31' },
      2026: { start: '2026-03-21' },
      2027: { start: '2027-03-10' },
      2028: { start: '2028-02-27' },
    },
  },
  {
    title: 'Good Friday',
    month: 4,
    day: 3,
    type: 'HOLIDAY',
    yearMap: {
      2025: { start: '2025-04-18' },
      2026: { start: '2026-04-03' },
      2027: { start: '2027-03-26' },
      2028: { start: '2028-04-14' },
    },
  },
  { title: 'Dr. B.R. Ambedkar Jayanti', month: 4, day: 14, type: 'HOLIDAY' },
  {
    title: 'Buddha Purnima',
    month: 5,
    day: 1,
    type: 'HOLIDAY',
    isLunarTentative: true,
    yearMap: {
      2025: { start: '2025-05-12' },
      2026: { start: '2026-05-01' },
      2027: { start: '2027-05-20' },
      2028: { start: '2028-05-08' },
    },
  },
  {
    title: 'Id-ul-Zuha (Bakrid)',
    month: 5,
    day: 27,
    type: 'HOLIDAY',
    isLunarTentative: true,
    description: 'Tentative lunar date - subject to crescent sighting',
    yearMap: {
      2025: { start: '2025-06-07' },
      2026: { start: '2026-05-27' },
      2027: { start: '2027-05-17' },
      2028: { start: '2028-05-05' },
    },
  },
  {
    title: 'Muharram',
    month: 6,
    day: 26,
    type: 'HOLIDAY',
    isLunarTentative: true,
    description: 'Tentative lunar date - verify locally',
    yearMap: {
      2025: { start: '2025-07-06' },
      2026: { start: '2026-06-26' },
      2027: { start: '2027-06-16' },
      2028: { start: '2028-06-04' },
    },
  },
  { title: 'Independence Day', month: 8, day: 15, type: 'HOLIDAY', description: 'Gazetted National Holiday' },
  {
    title: 'Janmashtami',
    month: 9,
    day: 4,
    type: 'HOLIDAY',
    isLunarTentative: true,
    yearMap: {
      2025: { start: '2025-08-16' },
      2026: { start: '2026-09-04' },
      2027: { start: '2027-08-25' },
      2028: { start: '2028-08-13' },
    },
  },
  { title: 'Gandhi Jayanti', month: 10, day: 2, type: 'HOLIDAY', description: 'Gazetted National Holiday' },
  {
    title: 'Dussehra (Vijayadashami)',
    month: 10,
    day: 20,
    type: 'HOLIDAY',
    isLunarTentative: true,
    yearMap: {
      2025: { start: '2025-10-02' },
      2026: { start: '2026-10-20' },
      2027: { start: '2027-10-09' },
      2028: { start: '2028-09-28' },
    },
  },
  {
    title: 'Diwali (Deepavali)',
    month: 11,
    day: 8,
    type: 'HOLIDAY',
    isLunarTentative: true,
    description: 'Tentative lunar date - verify against regional calendar',
    yearMap: {
      2025: { start: '2025-10-20' },
      2026: { start: '2026-11-08' },
      2027: { start: '2027-10-29' },
      2028: { start: '2028-10-17' },
    },
  },
  {
    title: 'Guru Nanak Jayanti',
    month: 11,
    day: 24,
    type: 'HOLIDAY',
    isLunarTentative: true,
    yearMap: {
      2025: { start: '2025-11-05' },
      2026: { start: '2026-11-24' },
      2027: { start: '2027-11-14' },
      2028: { start: '2028-11-02' },
    },
  },
  { title: 'Christmas Day', month: 12, day: 25, type: 'HOLIDAY', description: 'Gazetted National Holiday' },
];

const IN_REGIONAL_EXTRAS: Partial<Record<HolidayPackCode, RawPackHoliday[]>> = {
  IN_MP: [
    { title: 'Madhya Pradesh Foundation Day', month: 11, day: 1, type: 'RESTRICTED_HOLIDAY' },
    {
      title: 'Rangpanchami (Regional MP)',
      month: 3,
      day: 8,
      type: 'RESTRICTED_HOLIDAY',
      isLunarTentative: true,
      yearMap: {
        2025: { start: '2025-03-19' },
        2026: { start: '2026-03-08' },
        2027: { start: '2027-03-27' },
        2028: { start: '2028-03-16' },
      },
    },
  ],
  IN_MH: [
    { title: 'Chhatrapati Shivaji Maharaj Jayanti', month: 2, day: 19, type: 'HOLIDAY' },
    { title: 'Maharashtra Day', month: 5, day: 1, type: 'HOLIDAY' },
    {
      title: 'Ganesh Chaturthi',
      month: 9,
      day: 14,
      type: 'HOLIDAY',
      isLunarTentative: true,
      yearMap: {
        2025: { start: '2025-08-27' },
        2026: { start: '2026-09-14' },
        2027: { start: '2027-09-04' },
        2028: { start: '2028-08-23' },
      },
    },
  ],
  IN_KA: [
    {
      title: 'Ugadi',
      month: 3,
      day: 19,
      type: 'HOLIDAY',
      isLunarTentative: true,
      yearMap: {
        2025: { start: '2025-03-30' },
        2026: { start: '2026-03-19' },
        2027: { start: '2027-04-07' },
        2028: { start: '2028-03-27' },
      },
    },
    { title: 'Karnataka Rajyotsava', month: 11, day: 1, type: 'HOLIDAY' },
  ],
};

function generateUsFederalForYear(year: number): Array<{ title: string; dateKey: string; type: CalendarEventType }> {
  return [
    { title: "New Year's Day", dateKey: `${year}-01-01`, type: 'HOLIDAY' },
    { title: 'Martin Luther King Jr. Day', dateKey: nthWeekdayDateKey(year, 1, 1, 3), type: 'HOLIDAY' },
    { title: "Presidents' Day", dateKey: nthWeekdayDateKey(year, 2, 1, 3), type: 'HOLIDAY' },
    { title: 'Memorial Day', dateKey: nthWeekdayDateKey(year, 5, 1, -1), type: 'HOLIDAY' },
    { title: 'Juneteenth National Independence Day', dateKey: `${year}-06-19`, type: 'HOLIDAY' },
    { title: 'Independence Day', dateKey: `${year}-07-04`, type: 'HOLIDAY' },
    { title: 'Labor Day', dateKey: nthWeekdayDateKey(year, 9, 1, 1), type: 'HOLIDAY' },
    { title: 'Veterans Day', dateKey: `${year}-11-11`, type: 'HOLIDAY' },
    { title: 'Thanksgiving Day', dateKey: nthWeekdayDateKey(year, 11, 4, 4), type: 'HOLIDAY' },
    { title: 'Christmas Day', dateKey: `${year}-12-25`, type: 'HOLIDAY' },
  ];
}

function generateUkBankForYear(year: number): Array<{ title: string; dateKey: string; type: CalendarEventType }> {
  return [
    { title: "New Year's Day", dateKey: `${year}-01-01`, type: 'HOLIDAY' },
    { title: 'Early May Bank Holiday', dateKey: nthWeekdayDateKey(year, 5, 1, 1), type: 'HOLIDAY' },
    { title: 'Spring Bank Holiday', dateKey: nthWeekdayDateKey(year, 5, 1, -1), type: 'HOLIDAY' },
    { title: 'Summer Bank Holiday', dateKey: nthWeekdayDateKey(year, 8, 1, -1), type: 'HOLIDAY' },
    { title: 'Christmas Day', dateKey: `${year}-12-25`, type: 'HOLIDAY' },
    { title: 'Boxing Day', dateKey: `${year}-12-26`, type: 'HOLIDAY' },
  ];
}

export async function previewHolidaySuggestions(
  institutionId: string,
  params: {
    packCode: HolidayPackCode;
    startDateKey: string;
    endDateKey: string;
  }
): Promise<{
  pack: HolidayPackMeta;
  candidates: HolidaySuggestionCandidate[];
}> {
  const pack =
    SUPPORTED_HOLIDAY_PACKS.find((p) => p.code === params.packCode) || SUPPORTED_HOLIDAY_PACKS[0];

  const startYear = Number(params.startDateKey.slice(0, 4));
  const endYear = Number(params.endDateKey.slice(0, 4));
  const rawItems: Array<Omit<HolidaySuggestionCandidate, 'alreadyExists'>> = [];

  for (let year = startYear; year <= endYear; year++) {
    if (pack.country === 'US') {
      for (const h of generateUsFederalForYear(year)) {
        if (h.dateKey >= params.startDateKey && h.dateKey <= params.endDateKey) {
          rawItems.push({
            key: `${pack.code}:${h.dateKey}:${h.title}`,
            title: h.title,
            type: h.type,
            startDateKey: h.dateKey,
            endDateKey: h.dateKey,
            isLunarTentative: false,
            packCode: pack.code,
            confirmationStatus: 'PENDING_REVIEW',
            source: 'SUGGESTED',
          });
        }
      }
    } else if (pack.country === 'UK') {
      for (const h of generateUkBankForYear(year)) {
        if (h.dateKey >= params.startDateKey && h.dateKey <= params.endDateKey) {
          rawItems.push({
            key: `${pack.code}:${h.dateKey}:${h.title}`,
            title: h.title,
            type: h.type,
            startDateKey: h.dateKey,
            endDateKey: h.dateKey,
            isLunarTentative: false,
            packCode: pack.code,
            confirmationStatus: 'PENDING_REVIEW',
            source: 'SUGGESTED',
          });
        }
      }
    } else {
      const combined = [...IN_BASE_HOLIDAYS, ...(IN_REGIONAL_EXTRAS[pack.code] || [])];
      for (const h of combined) {
        const mapped = h.yearMap?.[year];
        const startDateKey = mapped?.start || `${year}-${pad2(h.month)}-${pad2(h.day)}`;
        const endDateKey = mapped?.end || startDateKey;
        if (startDateKey <= params.endDateKey && endDateKey >= params.startDateKey) {
          rawItems.push({
            key: `${pack.code}:${startDateKey}:${h.title}`,
            title: h.title,
            type: h.type,
            startDateKey,
            endDateKey,
            isLunarTentative: Boolean(h.isLunarTentative),
            description: h.description,
            packCode: pack.code,
            confirmationStatus: 'PENDING_REVIEW',
            source: 'SUGGESTED',
          });
        }
      }
    }
  }

  return TenantContext.run(institutionId, async () => {
    const existing = await CalendarEvent.find({
      institutionId,
      startDateKey: { $lte: params.endDateKey },
      endDateKey: { $gte: params.startDateKey },
    })
      .select('title startDateKey')
      .lean();

    const existingKeys = new Set(
      existing.map((e) => `${e.startDateKey}|${e.title.trim().toLowerCase()}`)
    );

    const candidates: HolidaySuggestionCandidate[] = rawItems
      .sort((a, b) => a.startDateKey.localeCompare(b.startDateKey))
      .map((item) => ({
        ...item,
        alreadyExists: existingKeys.has(
          `${item.startDateKey}|${item.title.trim().toLowerCase()}`
        ),
      }));

    return { pack, candidates };
  });
}
