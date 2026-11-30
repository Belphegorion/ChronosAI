import { z } from 'zod';
import { TimeConfigSchema } from './timeConfig.js';
import { UnavailableSlotSchema } from './venue.js';
import { CourseTypeSchema } from './course.js';
import { RuleTypeSchema } from './hodRule.js';
import { SolverStatusSchema, SessionTypeSchema } from './timetable.js';

export const SolveRequestPayloadSchema = z.object({
  institutionId: z.string().min(1, 'institutionId is required'),
  timetableId: z.string().min(1, 'timetableId is required'),
  academicYear: z.string().min(1),
  term: z.string().min(1),
  timeConfig: TimeConfigSchema,
  cohorts: z.array(z.object({
    id: z.string().min(1),
    code: z.string().min(1),
    headcount: z.number().int().positive(),
    baseVenueId: z.string().optional(),
  })),
  studentGroups: z.array(z.object({
    id: z.string().min(1),
    cohortId: z.string().min(1),
    code: z.string().min(1),
    headcount: z.number().int().positive(),
  })).default([]),
  educators: z.array(z.object({
    id: z.string().min(1),
    employeeCode: z.string().min(1),
    name: z.string().min(1),
    maxHoursPerDay: z.number().int().positive(),
    maxHoursPerWeek: z.number().int().positive(),
    unavailableSlots: z.array(UnavailableSlotSchema).default([]),
    preferredSlots: z.array(UnavailableSlotSchema).default([]),
  })),
  venues: z.array(z.object({
    id: z.string().min(1),
    code: z.string().min(1),
    capacity: z.number().int().positive(),
    venueTypeId: z.string().min(1),
    isSpare: z.boolean().default(false),
    unavailableSlots: z.array(UnavailableSlotSchema).default([]),
  })),
  courses: z.array(z.object({
    id: z.string().min(1),
    code: z.string().min(1),
    name: z.string().min(1),
    type: CourseTypeSchema,
    requiredVenueTypeId: z.string().optional(),
  })),
  offerings: z.array(z.object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    courseCode: z.string().optional(),
    courseName: z.string().optional(),
    cohortId: z.string().min(1),
    educatorId: z.string().min(1),
    studentGroupId: z.string().optional(),
    electiveBasketId: z.string().optional(),
    sessionsPerWeek: z.number().int().positive(),
    sessionDurationSlots: z.number().int().positive().default(1),
    requiredVenueTypeId: z.string().min(1),
    pinnedVenueId: z.string().optional(),
  })),
  electiveBaskets: z.array(z.object({
    id: z.string().min(1),
    code: z.string().min(1),
    courseIds: z.array(z.string()).min(1),
    cohortIds: z.array(z.string()).min(1),
  })).default([]),
  hodRules: z.array(z.object({
    id: z.string().min(1),
    ruleType: RuleTypeSchema,
    courseOfferingId: z.string().optional(),
    educatorId: z.string().optional(),
    targetDay: z.number().int().min(1).max(7).optional(),
    targetSlot: z.number().int().min(0).max(15).optional(),
    targetDuration: z.number().int().positive().optional(),
    quotaCount: z.number().int().positive().optional(),
    isHard: z.boolean().default(true),
    weight: z.number().positive().default(100),
  })).default([]),
  softWeights: z.object({
    minimizeEducatorGaps: z.number().optional(),
    balanceDailyLoad: z.number().optional(),
    honorPreferences: z.number().optional(),
  }).optional(),
  softConstraintWeights: z.record(z.string(), z.any()).optional(),
  solveOptions: z.object({
    timeLimitSeconds: z.number().int().positive().default(30),
    searchWorkers: z.number().int().positive().optional(),
    randomSeed: z.number().int().optional(),
    relativeGapLimit: z.number().min(0).max(1).optional(),
    logSearchProgress: z.boolean().optional(),
    maxMemoryMb: z.number().int().positive().optional(),
    incrementalMode: z.boolean().optional(),
    stabilityWeight: z.number().nonnegative().optional(),
  }).default({ timeLimitSeconds: 30 }),
  warmStartSessions: z.array(z.object({
    courseOfferingId: z.string().min(1),
    venueId: z.string().optional(),
    dayOfWeek: z.number().int().min(1).max(7).optional(),
    startSlotIndex: z.number().int().nonnegative().optional(),
    durationSlots: z.number().int().positive().optional(),
  })).optional(),
  fixedSessions: z.array(z.object({
    courseOfferingId: z.string().min(1),
    venueId: z.string().optional(),
    dayOfWeek: z.number().int().min(1).max(7).optional(),
    startSlotIndex: z.number().int().nonnegative().optional(),
    durationSlots: z.number().int().positive().optional(),
  })).optional(),
});

export type SolveRequestPayload = z.infer<typeof SolveRequestPayloadSchema>;

export const SolveResultSessionSchema = z.object({
  courseOfferingId: z.string().min(1),
  educatorId: z.string().min(1),
  venueId: z.string().min(1),
  cohortId: z.string().min(1),
  studentGroupId: z.string().optional(),
  dayOfWeek: z.number().int().min(1).max(7),
  startSlotIndex: z.number().int().nonnegative(),
  durationSlots: z.number().int().positive(),
  sessionType: SessionTypeSchema.default('LECTURE'),
});

export type SolveResultSession = z.infer<typeof SolveResultSessionSchema>;

export const SolverMetricsSchema = z.object({
  status: SolverStatusSchema,
  solveTimeMs: z.number().nonnegative(),
  firstSolutionTimeMs: z.number().nonnegative().optional(),
  buildTimeMs: z.number().nonnegative().optional(),
  objectiveValue: z.number().default(0),
  gapPercent: z.number().default(0),
  bestBound: z.number().optional(),
  numVariables: z.number().int().nonnegative().optional(),
  numConstraints: z.number().int().nonnegative().optional(),
  retainedFromWarmStart: z.number().int().nonnegative().optional(),
  peakMemoryMb: z.number().nonnegative().optional(),
});

export const SolveResultSchema = z.object({
  status: SolverStatusSchema,
  solveTimeMs: z.number().nonnegative(),
  objectiveValue: z.number().default(0),
  gapPercent: z.number().default(0),
  sessions: z.array(SolveResultSessionSchema).default([]),
  metrics: SolverMetricsSchema.optional(),
  conflictingRuleIds: z.array(z.string()).optional(),
  musCoreRuleIds: z.array(z.string()).optional(),
  musExplanation: z.string().optional(),
  diagnostics: z.record(z.string(), z.any()).optional(),
});

export type SolveResult = z.infer<typeof SolveResultSchema>;

export const SolverJobStatusSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
]);
export type SolverJobStatus = z.infer<typeof SolverJobStatusSchema>;
