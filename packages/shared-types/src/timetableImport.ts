import { z } from 'zod';

export const ImportLayoutSchema = z.enum([
  'FLAT_LIST',
  'CLASS_GRID',
  'EDUCATOR_GRID',
  'VENUE_GRID',
  'UNKNOWN',
]);
export type ImportLayout = z.infer<typeof ImportLayoutSchema>;

export const ImportSessionStatusSchema = z.enum([
  'UPLOADED',
  'PROCESSING',
  'MAPPED',
  'RECONCILED',
  'AUDITED',
  'COMMITTED',
  'ROLLED_BACK',
  'CANCELLED',
  'FAILED',
]);
export type ImportSessionStatus = z.infer<typeof ImportSessionStatusSchema>;

export const ImportIssueSeveritySchema = z.enum(['ERROR', 'WARNING', 'INFO']);
export type ImportIssueSeverity = z.infer<typeof ImportIssueSeveritySchema>;

export const ImportIssueCategorySchema = z.enum([
  'HARD_CONFLICT',
  'STRUCTURAL',
  'WORKLOAD_QUALITY',
  'CALENDAR_FIT',
  'DATA_QUALITY',
]);
export type ImportIssueCategory = z.infer<typeof ImportIssueCategorySchema>;

export const ImportIssueResolutionStatusSchema = z.enum([
  'OPEN',
  'FIXED_INLINE',
  'SUGGESTION_ACCEPTED',
  'IGNORED',
  'RESOLVED_BY_SOLVER',
]);
export type ImportIssueResolutionStatus = z.infer<typeof ImportIssueResolutionStatusSchema>;

export const ImportFieldMappingSchema = z.object({
  layout: ImportLayoutSchema,
  sheetNames: z.array(z.string()).default([]),
  orientation: z.enum(['DAYS_AS_ROWS', 'DAYS_AS_COLS', 'FLAT']).default('FLAT'),
  headerRowIndex: z.number().int().min(0).default(0),
  cellDelimiter: z.string().max(10).default('\n'),
  cellPartOrder: z
    .array(z.enum(['course', 'educator', 'venue', 'cohort', 'sessionType']))
    .default(['course', 'educator', 'venue']),
  columns: z
    .object({
      cohort: z.string().optional(),
      day: z.string().optional(),
      period: z.string().optional(),
      duration: z.string().optional(),
      course: z.string().optional(),
      educator: z.string().optional(),
      venue: z.string().optional(),
      sessionType: z.string().optional(),
    })
    .default({}),
  defaultCohortName: z.string().optional(),
  defaultDepartmentCode: z.string().optional(),
});
export type ImportFieldMapping = z.infer<typeof ImportFieldMappingSchema>;

/**
 * Strict JSON schema for optional AI mapping assistance (temperature=0, untrusted data fenced).
 */
export const AiMappingSuggestionSchema = z.object({
  layout: ImportLayoutSchema,
  orientation: z.enum(['DAYS_AS_ROWS', 'DAYS_AS_COLS', 'FLAT']),
  headerRowIndex: z.number().int().min(0).max(50),
  cellDelimiter: z.string().max(10).default('\n'),
  cellPartOrder: z
    .array(z.enum(['course', 'educator', 'venue', 'cohort', 'sessionType']))
    .min(1)
    .max(5),
  columns: z.object({
    cohort: z.string().max(80).optional().nullable(),
    day: z.string().max(80).optional().nullable(),
    period: z.string().max(80).optional().nullable(),
    duration: z.string().max(80).optional().nullable(),
    course: z.string().max(80).optional().nullable(),
    educator: z.string().max(80).optional().nullable(),
    venue: z.string().max(80).optional().nullable(),
    sessionType: z.string().max(80).optional().nullable(),
  }),
  confidence: z.number().min(0).max(1),
  rationale: z.string().max(300),
});
export type AiMappingSuggestion = z.infer<typeof AiMappingSuggestionSchema>;

export const ImportIssueResolutionInputSchema = z
  .object({
    resolutionStatus: ImportIssueResolutionStatusSchema,
    ignoredReason: z.string().trim().max(300).optional(),
    inlinePatch: z
      .object({
        slotIndex: z.string().optional(),
        day: z.number().int().min(1).max(7).optional(),
        startSlot: z.number().int().min(0).max(15).optional(),
        duration: z.number().int().min(1).max(8).optional(),
        courseRaw: z.string().optional(),
        educatorRaw: z.string().optional(),
        venueRaw: z.string().optional(),
        cohortRaw: z.string().optional(),
        sessionType: z.enum(['LECTURE', 'TUTORIAL', 'PRACTICAL']).optional(),
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.resolutionStatus === 'IGNORED' && (!data.ignoredReason || data.ignoredReason.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'A brief reason (min 3 characters) is required when ignoring a warning or issue.',
        path: ['ignoredReason'],
      });
    }
  });

export const ImportCommitOptionsSchema = z.object({
  timetableName: z.string().trim().min(2).max(120).optional(),
  academicYear: z.string().trim().min(4).max(30).optional(),
  term: z.string().trim().min(1).max(30).optional(),
  publishImmediately: z.boolean().default(true),
  applyProposedTimeConfig: z.boolean().default(true),
  markOnboardingComplete: z.boolean().default(true),
  acknowledgeDraftWarnings: z.boolean().default(false),
});
