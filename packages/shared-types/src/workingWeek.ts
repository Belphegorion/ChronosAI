import { z } from 'zod';

export const DayScheduleModeSchema = z.enum(['FULL_DAY', 'HALF_DAY', 'HOLIDAY']);
export type DayScheduleMode = z.infer<typeof DayScheduleModeSchema>;

export const DayScheduleEntrySchema = z.object({
  day: z.number().int().min(1).max(7),
  mode: DayScheduleModeSchema.default('FULL_DAY'),
  maxSlotCount: z.number().int().min(1).max(16).optional(),
  label: z.string().trim().max(80).optional(),
});
export type DayScheduleEntry = z.infer<typeof DayScheduleEntrySchema>;

export const HalfDayConfigSchema = z.object({
  day: z.number().int().min(1).max(7),
  maxSlotCount: z.number().int().min(1).max(16),
  label: z.string().trim().max(80).optional(),
});
export type HalfDayConfig = z.infer<typeof HalfDayConfigSchema>;

export const AlternatingWeekPatternSchema = z.enum([
  'NONE',
  'ODD_WEEKS_WORKING',
  'EVEN_WEEKS_WORKING',
  'FIRST_THIRD_WORKING',
  'SECOND_FOURTH_OFF',
  'FIRST_THIRD_OFF',
  'CUSTOM_WEEKS_OFF',
]);
export type AlternatingWeekPattern = z.infer<typeof AlternatingWeekPatternSchema>;

export const AlternatingWeeksConfigSchema = z.object({
  enabled: z.boolean().default(false),
  affectedDay: z.number().int().min(1).max(7).default(6),
  pattern: AlternatingWeekPatternSchema.default('NONE'),
  offWeeksOfMonth: z.array(z.number().int().min(1).max(5)).default([]),
  affectedDayMode: z.enum(['FULL_DAY', 'HALF_DAY']).default('FULL_DAY'),
  halfDayMaxSlots: z.number().int().min(1).max(16).optional(),
  anchorDateKey: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'anchorDateKey must be YYYY-MM-DD')
    .optional(),
});
export type AlternatingWeeksConfig = z.infer<typeof AlternatingWeeksConfigSchema>;

export const RegulatoryPresetSchema = z.enum([
  'UGC_AICTE_INDIA',
  'US_CREDIT_HOUR',
  'ECTS_EUROPE',
  'CUSTOM',
]);
export type RegulatoryPreset = z.infer<typeof RegulatoryPresetSchema>;

export const WorkingWeekConfigSchema = z.object({
  workingDays: z
    .array(z.number().int().min(1).max(7))
    .min(1, 'At least 1 working day must be configured')
    .max(7)
    .default([1, 2, 3, 4, 5]),
  daySchedules: z.array(DayScheduleEntrySchema).optional(),
  halfDays: z.array(HalfDayConfigSchema).default([]),
  alternatingWeeks: AlternatingWeeksConfigSchema.default({
    enabled: false,
    affectedDay: 6,
    pattern: 'NONE',
    offWeeksOfMonth: [],
    affectedDayMode: 'FULL_DAY',
  }),
  dayOrderMode: z.boolean().default(false),
  dayOrderCount: z.number().int().min(1).max(7).default(5),
  regulatoryPreset: RegulatoryPresetSchema.default('UGC_AICTE_INDIA'),
  halfDayTeachingWeight: z.number().min(0.25).max(1).default(1.0),
});
export type WorkingWeekConfig = z.infer<typeof WorkingWeekConfigSchema>;

export function cloneDefaultWorkingWeekConfig(
  workingDays: number[] = [1, 2, 3, 4, 5]
): WorkingWeekConfig {
  const uniqueDays = Array.from(new Set(workingDays)).sort((a, b) => a - b);
  return {
    workingDays: uniqueDays,
    daySchedules: [1, 2, 3, 4, 5, 6, 7].map((day) => ({
      day,
      mode: uniqueDays.includes(day) ? 'FULL_DAY' : 'HOLIDAY',
    })),
    halfDays: [],
    alternatingWeeks: {
      enabled: false,
      affectedDay: 6,
      pattern: 'NONE',
      offWeeksOfMonth: [],
      affectedDayMode: 'FULL_DAY',
    },
    dayOrderMode: false,
    dayOrderCount: Math.min(7, Math.max(1, uniqueDays.length || 5)),
    regulatoryPreset: 'UGC_AICTE_INDIA',
    halfDayTeachingWeight: 1.0,
  };
}

/**
 * Synchronizes workingDays, daySchedules, and halfDays into a consistent WorkingWeekConfig.
 */
export function normalizeWorkingWeekConfig(
  raw: Partial<WorkingWeekConfig> | undefined,
  fallbackDays: number[] = [1, 2, 3, 4, 5],
  slotsPerDay: number = 7
): WorkingWeekConfig {
  const base = cloneDefaultWorkingWeekConfig(fallbackDays);
  if (!raw) return base;

  const mergedDaySchedules: DayScheduleEntry[] = [1, 2, 3, 4, 5, 6, 7].map((day) => {
    const explicit = raw.daySchedules?.find((d) => d.day === day);
    const half = raw.halfDays?.find((h) => h.day === day);
    if (explicit) {
      return {
        day,
        mode: explicit.mode,
        maxSlotCount:
          explicit.mode === 'HALF_DAY'
            ? Math.min(slotsPerDay, Math.max(1, explicit.maxSlotCount ?? Math.ceil(slotsPerDay / 2)))
            : undefined,
        label: explicit.label,
      };
    }
    if (half) {
      return {
        day,
        mode: 'HALF_DAY' as const,
        maxSlotCount: Math.min(slotsPerDay, Math.max(1, half.maxSlotCount)),
        label: half.label,
      };
    }
    const activeList = Array.isArray(raw.workingDays) && raw.workingDays.length > 0
      ? raw.workingDays
      : fallbackDays;
    return {
      day,
      mode: activeList.includes(day) ? ('FULL_DAY' as const) : ('HOLIDAY' as const),
    };
  });

  // Ensure alternating-week affected day is present in workingDays when enabled
  const alt = raw.alternatingWeeks
    ? {
        enabled: Boolean(raw.alternatingWeeks.enabled),
        affectedDay: raw.alternatingWeeks.affectedDay ?? 6,
        pattern: raw.alternatingWeeks.pattern ?? 'NONE',
        offWeeksOfMonth: Array.isArray(raw.alternatingWeeks.offWeeksOfMonth)
          ? Array.from(new Set(raw.alternatingWeeks.offWeeksOfMonth)).filter((n) => n >= 1 && n <= 5).sort()
          : [],
        affectedDayMode: raw.alternatingWeeks.affectedDayMode ?? 'FULL_DAY',
        halfDayMaxSlots: raw.alternatingWeeks.halfDayMaxSlots
          ? Math.min(slotsPerDay, Math.max(1, raw.alternatingWeeks.halfDayMaxSlots))
          : undefined,
        anchorDateKey: raw.alternatingWeeks.anchorDateKey,
      }
    : base.alternatingWeeks;

  if (alt.enabled && alt.pattern !== 'NONE') {
    const idx = mergedDaySchedules.findIndex((d) => d.day === alt.affectedDay);
    if (idx !== -1 && mergedDaySchedules[idx].mode === 'HOLIDAY') {
      mergedDaySchedules[idx] = {
        day: alt.affectedDay,
        mode: alt.affectedDayMode === 'HALF_DAY' ? 'HALF_DAY' : 'FULL_DAY',
        maxSlotCount:
          alt.affectedDayMode === 'HALF_DAY'
            ? Math.min(slotsPerDay, Math.max(1, alt.halfDayMaxSlots ?? Math.ceil(slotsPerDay / 2)))
            : undefined,
        label: alt.pattern === 'SECOND_FOURTH_OFF' ? 'Working Saturday (1st/3rd/5th)' : undefined,
      };
    }
  }

  const workingDays = mergedDaySchedules
    .filter((d) => d.mode !== 'HOLIDAY')
    .map((d) => d.day)
    .sort((a, b) => a - b);

  const halfDays: HalfDayConfig[] = mergedDaySchedules
    .filter((d) => d.mode === 'HALF_DAY')
    .map((d) => ({
      day: d.day,
      maxSlotCount: Math.min(slotsPerDay, Math.max(1, d.maxSlotCount ?? Math.ceil(slotsPerDay / 2))),
      ...(d.label ? { label: d.label } : {}),
    }));

  return {
    workingDays: workingDays.length > 0 ? workingDays : [...fallbackDays],
    daySchedules: mergedDaySchedules,
    halfDays,
    alternatingWeeks: alt,
    dayOrderMode: Boolean(raw.dayOrderMode),
    dayOrderCount: Math.min(7, Math.max(1, raw.dayOrderCount ?? (workingDays.length || 5))),
    regulatoryPreset: raw.regulatoryPreset ?? 'UGC_AICTE_INDIA',
    halfDayTeachingWeight:
      typeof raw.halfDayTeachingWeight === 'number' &&
      raw.halfDayTeachingWeight >= 0.25 &&
      raw.halfDayTeachingWeight <= 1
        ? raw.halfDayTeachingWeight
        : 1.0,
  };
}
