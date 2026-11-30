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
