import { z } from 'zod';

export const TimeBreakSchema = z.object({
  afterSlot: z.number().int().min(1, 'afterSlot must be at least 1 (after Period 1)'),
  minutes: z.number().int().min(5, 'Break minutes must be at least 5').max(180, 'Break minutes cannot exceed 180'),
  label: z.string().min(1, 'Break label is required').max(100, 'Break label too long'),
});

export type TimeBreak = z.infer<typeof TimeBreakSchema>;

export const TimeConfigSchema = z.object({
  days: z.array(z.number().int().min(1).max(7))
    .min(1, 'At least 1 academic day must be configured')
    .max(7, 'Cannot exceed 7 academic days per week')
    .refine((items) => new Set(items).size === items.length, {
      message: 'Configured days must be unique',
    }),
  dayStart: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, {
    message: 'dayStart must be in HH:mm 24-hour format (e.g. 08:30 or 09:00)',
  }),
  slotMinutes: z.number().int().min(15, 'Slot duration must be at least 15 minutes').max(180, 'Slot duration cannot exceed 180 minutes'),
  slotsPerDay: z.number().int().min(1, 'Must have at least 1 slot per day').max(16, 'Cannot exceed 16 slots per day'),
  breaks: z.array(TimeBreakSchema).default([]),
}).superRefine((data, ctx) => {
  const seenSlots = new Set<number>();
  for (let i = 0; i < data.breaks.length; i++) {
    const b = data.breaks[i];
    if (b.afterSlot >= data.slotsPerDay) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Break afterSlot (${b.afterSlot}) must be strictly less than slotsPerDay (${data.slotsPerDay})`,
        path: ['breaks', i, 'afterSlot'],
      });
    }
    if (seenSlots.has(b.afterSlot)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate break defined after slot ${b.afterSlot}`,
        path: ['breaks', i, 'afterSlot'],
      });
    }
    seenSlots.add(b.afterSlot);
  }
});

export type TimeConfig = z.infer<typeof TimeConfigSchema>;

export const DEFAULT_TIME_CONFIG: Readonly<TimeConfig> = Object.freeze({
  days: [1, 2, 3, 4, 5],
  dayStart: '09:00',
  slotMinutes: 60,
  slotsPerDay: 7,
  breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
});

export function cloneDefaultTimeConfig(): TimeConfig {
  return {
    days: [...DEFAULT_TIME_CONFIG.days],
    dayStart: DEFAULT_TIME_CONFIG.dayStart,
    slotMinutes: DEFAULT_TIME_CONFIG.slotMinutes,
    slotsPerDay: DEFAULT_TIME_CONFIG.slotsPerDay,
    breaks: DEFAULT_TIME_CONFIG.breaks.map((item) => ({ ...item })),
  };
}

export interface SlotTimeWindow {
  startMinutes: number;
  endMinutes: number;
  startTime: string;
  endTime: string;
  rangeLabel: string;
}

function formatClockMinutes(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function computeSlotTimeWindow(
  timeConfig: Pick<TimeConfig, 'dayStart' | 'slotMinutes' | 'breaks'>,
  slotIdx: number,
  durationSlots = 1
): SlotTimeWindow {
  const [startH, startM] = String(timeConfig?.dayStart || '09:00').split(':').map(Number);
  const slotMin = Number(timeConfig?.slotMinutes || 60);
  const breaks = Array.isArray(timeConfig?.breaks) ? timeConfig.breaks : [];

  const getStartMinutes = (idx: number): number => {
    let total = (Number.isFinite(startH) ? startH : 9) * 60 + (Number.isFinite(startM) ? startM : 0) + idx * slotMin;
    for (const br of breaks) {
      if (idx >= br.afterSlot) {
        total += br.minutes;
      }
    }
    return total;
  };

  const safeSlotIdx = Math.max(0, slotIdx);
  const safeDuration = Math.max(1, durationSlots);
  const s = getStartMinutes(safeSlotIdx);
  const e = getStartMinutes(safeSlotIdx + safeDuration - 1) + slotMin;
  const startTime = formatClockMinutes(s);
  const endTime = formatClockMinutes(e);
  return {
    startMinutes: s,
    endMinutes: e,
    startTime,
    endTime,
    rangeLabel: `${startTime}-${endTime}`,
  };
}

/**
 * Resolves the zero-based slot boundary separating FIRST_HALF and SECOND_HALF leaves.
 * Periods strictly `< splitSlot` belong to FIRST_HALF; `>= splitSlot` belong to SECOND_HALF.
 */
export function resolveHalfDaySplitSlot(
  timeConfig: Pick<TimeConfig, 'slotsPerDay' | 'breaks'>,
  explicitSplitSlot?: number
): number {
  const slotsPerDay = Math.max(2, timeConfig.slotsPerDay || 7);
  if (
    typeof explicitSplitSlot === 'number' &&
    Number.isInteger(explicitSplitSlot) &&
    explicitSplitSlot >= 1 &&
    explicitSplitSlot < slotsPerDay
  ) {
    return explicitSplitSlot;
  }

  const breaks = Array.isArray(timeConfig.breaks) ? timeConfig.breaks : [];
  if (breaks.length > 0) {
    const lunchBreak = breaks.find((b) => /lunch|recess|mid|noon/i.test(b.label));
    if (lunchBreak && lunchBreak.afterSlot >= 1 && lunchBreak.afterSlot < slotsPerDay) {
      return lunchBreak.afterSlot;
    }
    const longestBreak = [...breaks].sort((a, b) => b.minutes - a.minutes)[0];
    if (longestBreak && longestBreak.afterSlot >= 1 && longestBreak.afterSlot < slotsPerDay) {
      return longestBreak.afterSlot;
    }
  }

  return Math.ceil(slotsPerDay / 2);
}
