import { z } from 'zod';

export const SessionTypeSchema = z.enum(['LECTURE', 'TUTORIAL', 'PRACTICAL']);
export type SessionType = z.infer<typeof SessionTypeSchema>;

export const SessionStatusSchema = z.enum(['SCHEDULED', 'CANCELLED', 'SUBSTITUTED']);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const SessionSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  timetableId: z.string().min(1, 'timetableId is required'),
  courseOfferingId: z.string().min(1, 'courseOfferingId is required'),
  educatorId: z.string().min(1, 'educatorId is required'),
  venueId: z.string().min(1, 'venueId is required'),
  cohortId: z.string().min(1, 'cohortId is required'),
  studentGroupId: z.string().optional(),
  dayOfWeek: z.number().int().min(1, 'Day must be 1..7').max(7, 'Day must be 1..7'),
  startSlotIndex: z.number().int().min(0, 'Slot index must be non-negative'),
  durationSlots: z.number().int().min(1, 'Duration must be at least 1 slot').max(8),
  sessionType: SessionTypeSchema.default('LECTURE'),
  status: SessionStatusSchema.default('SCHEDULED'),
  isOverridden: z.boolean().default(false).optional(),
  overrideReason: z.string().optional(),
  overrideDetails: z.record(z.any()).optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Session = z.infer<typeof SessionSchema>;

export const TimetableStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export type TimetableStatus = z.infer<typeof TimetableStatusSchema>;

export const SolverStatusSchema = z.enum(['OPTIMAL', 'FEASIBLE', 'INFEASIBLE', 'TIMEOUT']);
export type SolverStatus = z.infer<typeof SolverStatusSchema>;

export const SolveMetaSchema = z.object({
  solverStatus: SolverStatusSchema,
  solveTimeMs: z.number().nonnegative(),
  objectiveValue: z.number().default(0),
  gapPercent: z.number().default(0),
  musExplanation: z.string().optional(),
});

export type SolveMeta = z.infer<typeof SolveMetaSchema>;

export const TimetableSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  academicYear: z.string().min(4).max(20),
  term: z.string().min(1).max(20).default('ODD'),
  version: z.number().int().min(1).default(1),
  name: z.string().min(2).max(100),
  status: TimetableStatusSchema.default('DRAFT'),
  solveMeta: SolveMetaSchema.default({
    solverStatus: 'FEASIBLE',
    solveTimeMs: 0,
    objectiveValue: 0,
    gapPercent: 0,
  }),
  publishedAt: z.coerce.date().optional(),
  publishedBy: z.string().optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Timetable = z.infer<typeof TimetableSchema>;

export const DisruptionScenarioSchema = z.enum(['FACULTY_ABSENCE', 'VENUE_UNAVAILABLE']);
export type DisruptionScenario = z.infer<typeof DisruptionScenarioSchema>;

export const DisruptionRequestSchema = z.object({
  scenario: DisruptionScenarioSchema,
  educatorId: z.string().optional(),
  venueId: z.string().optional(),
  day: z.number().int().min(1).max(7),
  reason: z.string().optional(),
});
export type DisruptionRequest = z.infer<typeof DisruptionRequestSchema>;

export const SessionOverrideRequestSchema = z.object({
  sessionId: z.string().min(1, 'sessionId is required'),
  day: z.number().int().min(1).max(7).optional(),
  slot: z.number().int().min(0).max(15).optional(),
  duration: z.number().int().min(1).max(8).optional(),
  educatorId: z.string().optional(),
  venueId: z.string().optional(),
  manualOverride: z.boolean().default(true),
  overrideReason: z.string().optional(),
  clearOverride: z.boolean().optional(),
});
export type SessionOverrideRequest = z.infer<typeof SessionOverrideRequestSchema>;

export const OnTheFlyAdjustmentTypeSchema = z.enum([
  'MOVE',
  'SWAP',
  'SUBSTITUTE',
  'VENUE_RELOCATION',
  'CUSTOM',
]);
export type OnTheFlyAdjustmentType = z.infer<typeof OnTheFlyAdjustmentTypeSchema>;

export const OnTheFlyAdjustmentItemSchema = z.object({
  sessionId: z.string().min(1, 'sessionId is required'),
  day: z.number().int().min(1).max(7).optional(),
  slot: z.number().int().min(0).max(15).optional(),
  duration: z.number().int().min(1).max(8).optional(),
  educatorId: z.string().optional(),
  venueId: z.string().optional(),
  isOverridden: z.boolean().optional(),
  overrideReason: z.string().optional(),
});
export type OnTheFlyAdjustmentItem = z.infer<typeof OnTheFlyAdjustmentItemSchema>;

export const OnTheFlyAdjustmentRequestSchema = z.object({
  targetDay: z.number().int().min(1).max(7).optional(),
  actionType: OnTheFlyAdjustmentTypeSchema.default('CUSTOM'),
  adjustments: z.array(OnTheFlyAdjustmentItemSchema).min(1, 'At least one adjustment is required'),
  manualOverride: z.boolean().default(false),
  overrideReason: z.string().optional(),
  note: z.string().optional(),
  dryRun: z.boolean().optional(),
});
export type OnTheFlyAdjustmentRequest = z.infer<typeof OnTheFlyAdjustmentRequestSchema>;
