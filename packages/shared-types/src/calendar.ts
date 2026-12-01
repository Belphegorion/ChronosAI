import { z } from 'zod';
import { RegulatoryPresetSchema } from './workingWeek.js';

export const DateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD');

export const HHMMTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Time must be in HH:mm 24-hour format');

export const AcademicYearStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']);
export type AcademicYearStatus = z.infer<typeof AcademicYearStatusSchema>;

export const AcademicYearSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1),
  name: z.string().trim().min(2).max(40),
  startDateKey: DateKeySchema,
  endDateKey: DateKeySchema,
  status: AcademicYearStatusSchema.default('DRAFT'),
  minTeachingDays: z.number().int().min(1).max(366).default(180),
  regulatoryPreset: RegulatoryPresetSchema.default('UGC_AICTE_INDIA'),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});
export type AcademicYear = z.infer<typeof AcademicYearSchema>;

export const CreateAcademicYearSchema = AcademicYearSchema.omit({
  _id: true,
  id: true,
  institutionId: true,
  createdAt: true,
  updatedAt: true,
}).refine((d) => d.startDateKey <= d.endDateKey, {
  message: 'startDateKey must be on or before endDateKey',
  path: ['endDateKey'],
});
export type CreateAcademicYearInput = z.infer<typeof CreateAcademicYearSchema>;

export const UpdateAcademicYearSchema = AcademicYearSchema.omit({
  _id: true,
  id: true,
  institutionId: true,
  createdAt: true,
  updatedAt: true,
}).partial();

export const TermTypeSchema = z.enum(['ODD', 'EVEN', 'ANNUAL', 'SUMMER', 'TRIMESTER']);
export type TermType = z.infer<typeof TermTypeSchema>;

export const TermStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED']);
export type TermStatus = z.infer<typeof TermStatusSchema>;

export const TermSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1),
  academicYearId: z.string().min(1),
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(30).toUpperCase(),
  type: TermTypeSchema.default('ODD'),
  startDateKey: DateKeySchema,
  endDateKey: DateKeySchema,
  status: TermStatusSchema.default('DRAFT'),
  minTeachingDays: z.number().int().min(1).max(366).default(90),
  minTeachingWeeks: z.number().int().min(1).max(52).default(15),
  activeTimetableId: z.string().optional(),
  dayOrderStartIndex: z.number().int().min(1).max(7).default(1),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});
export type Term = z.infer<typeof TermSchema>;

export const CreateTermSchema = TermSchema.omit({
  _id: true,
  id: true,
  institutionId: true,
  createdAt: true,
  updatedAt: true,
}).refine((d) => d.startDateKey <= d.endDateKey, {
  message: 'Term startDateKey must be on or before endDateKey',
  path: ['endDateKey'],
});

export const UpdateTermSchema = TermSchema.omit({
  _id: true,
  id: true,
  institutionId: true,
  createdAt: true,
  updatedAt: true,
}).partial();

export const CalendarEventTypeSchema = z.enum([
  'HOLIDAY',
  'RESTRICTED_HOLIDAY',
  'EXAM',
  'VACATION',
  'INSTITUTE_EVENT',
  'WORKING_DAY_OVERRIDE',
  'COMPENSATORY_DAY',
]);
export type CalendarEventType = z.infer<typeof CalendarEventTypeSchema>;

export const CalendarEventScopeSchema = z.enum([
  'INSTITUTE',
  'DEPARTMENT',
  'ACADEMIC_YEAR',
  'COHORT',
]);
export type CalendarEventScope = z.infer<typeof CalendarEventScopeSchema>;

export const CalendarEventSourceSchema = z.enum(['MANUAL', 'IMPORT', 'SUGGESTED', 'EXAM_TIMETABLE']);
export type CalendarEventSource = z.infer<typeof CalendarEventSourceSchema>;

export const CalendarConfirmationStatusSchema = z.enum(['CONFIRMED', 'PENDING_REVIEW']);
export type CalendarConfirmationStatus = z.infer<typeof CalendarConfirmationStatusSchema>;

export const CalendarRecurrenceSchema = z.object({
  freq: z.enum(['NONE', 'WEEKLY', 'MONTHLY_NTH_WEEKDAY', 'YEARLY_FIXED']).default('NONE'),
  interval: z.number().int().min(1).max(12).default(1),
  byWeekDay: z.array(z.number().int().min(1).max(7)).optional(),
  nth: z.number().int().min(-1).max(5).optional(),
  untilDateKey: DateKeySchema.optional(),
  exDates: z.array(DateKeySchema).default([]),
});
export type CalendarRecurrence = z.infer<typeof CalendarRecurrenceSchema>;

export const CalendarOverrideConfigSchema = z.object({
  followDayOfWeek: z.number().int().min(1).max(7).optional(),
  followDayOrder: z.number().int().min(1).max(7).optional(),
  maxSlotCount: z.number().int().min(1).max(16).optional(),
  blackoutVenues: z.boolean().optional(),
  blackoutEducators: z.boolean().optional(),
});
export type CalendarOverrideConfig = z.infer<typeof CalendarOverrideConfigSchema>;

export const CalendarEventSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1),
  academicYearId: z.string().min(1),
  termId: z.string().optional(),
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(500).optional(),
  type: CalendarEventTypeSchema,
  startDateKey: DateKeySchema,
  endDateKey: DateKeySchema,
  affectsTeaching: z.boolean().optional(),
  scope: CalendarEventScopeSchema.default('INSTITUTE'),
  scopeIds: z.array(z.string()).default([]),
  recurrence: CalendarRecurrenceSchema.optional(),
  overrideConfig: CalendarOverrideConfigSchema.optional(),
  source: CalendarEventSourceSchema.default('MANUAL'),
  confirmationStatus: CalendarConfirmationStatusSchema.default('CONFIRMED'),
  isLunarTentative: z.boolean().default(false),
  importBatchId: z.string().optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

export const CreateCalendarEventSchema = CalendarEventSchema.omit({
  _id: true,
  id: true,
  institutionId: true,
  createdAt: true,
  updatedAt: true,
}).refine((d) => d.startDateKey <= d.endDateKey, {
  message: 'Event startDateKey must be on or before endDateKey',
  path: ['endDateKey'],
});

export const UpdateCalendarEventSchema = CalendarEventSchema.omit({
  _id: true,
  id: true,
  institutionId: true,
  createdAt: true,
  updatedAt: true,
}).partial();

export const CalendarDayExceptionActionSchema = z.enum([
  'CANCELLED',
  'RESCHEDULED',
  'SUBSTITUTED',
  'COMPENSATORY_ADD',
]);
export type CalendarDayExceptionAction = z.infer<typeof CalendarDayExceptionActionSchema>;

export const CreateCalendarDayExceptionSchema = z.object({
  academicYearId: z.string().min(1),
  termId: z.string().optional(),
  timetableId: z.string().min(1),
  dateKey: DateKeySchema,
  action: CalendarDayExceptionActionSchema,
  baseSessionId: z.string().optional(),
  courseOfferingId: z.string().optional(),
  courseId: z.string().optional(),
  cohortId: z.string().optional(),
  educatorId: z.string().optional(),
  venueId: z.string().optional(),
  studentGroupId: z.string().optional(),
  startSlotIndex: z.number().int().min(0).max(15).optional(),
  durationSlots: z.number().int().min(1).max(8).optional(),
  sessionType: z.enum(['LECTURE', 'TUTORIAL', 'PRACTICAL']).optional(),
  reason: z.string().trim().min(2).max(240),
  calendarEventId: z.string().optional(),
});
export type CreateCalendarDayExceptionInput = z.infer<typeof CreateCalendarDayExceptionSchema>;

// -------------------- Exam Timetable Schemas --------------------

export const ExamTypeSchema = z.enum([
  'MID_SEM',
  'END_SEM',
  'PRACTICAL',
  'INTERNAL',
  'REMEDIAL',
]);
export type ExamType = z.infer<typeof ExamTypeSchema>;

export const ExamTimetableStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
export type ExamTimetableStatus = z.infer<typeof ExamTimetableStatusSchema>;

export const ExamShiftSchema = z.object({
  label: z.string().trim().min(1).max(60),
  startTime: HHMMTimeSchema,
  endTime: HHMMTimeSchema,
});
export type ExamShift = z.infer<typeof ExamShiftSchema>;

export const ExamSessionEntrySchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  dateKey: DateKeySchema,
  startTime: HHMMTimeSchema,
  endTime: HHMMTimeSchema,
  shiftLabel: z.string().trim().max(60).optional(),
  courseId: z.string().optional(),
  courseCode: z.string().trim().min(1).max(40),
  courseName: z.string().trim().min(1).max(140),
  cohortIds: z.array(z.string().min(1)).min(1, 'Select at least one cohort'),
  venueIds: z.array(z.string().min(1)).default([]),
  invigilatorIds: z.array(z.string().min(1)).default([]),
  examType: ExamTypeSchema.default('MID_SEM'),
  notes: z.string().trim().max(300).optional(),
});
export type ExamSessionEntry = z.infer<typeof ExamSessionEntrySchema>;

export const CreateExamTimetableSchema = z
  .object({
    academicYearId: z.string().min(1),
    termId: z.string().optional(),
    name: z.string().trim().min(2).max(120),
    examType: ExamTypeSchema.default('MID_SEM'),
    startDateKey: DateKeySchema,
    endDateKey: DateKeySchema,
    suspendRegularClasses: z.boolean().default(true),
    blackoutVenues: z.boolean().default(true),
    blackoutEducators: z.boolean().default(false),
    scope: CalendarEventScopeSchema.default('INSTITUTE'),
    scopeIds: z.array(z.string()).default([]),
    entries: z.array(ExamSessionEntrySchema).default([]),
  })
  .refine((d) => d.startDateKey <= d.endDateKey, {
    message: 'Exam window startDateKey must be on or before endDateKey',
    path: ['endDateKey'],
  });
export type CreateExamTimetableInput = z.infer<typeof CreateExamTimetableSchema>;

export const UpdateExamTimetableSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  examType: ExamTypeSchema.optional(),
  startDateKey: DateKeySchema.optional(),
  endDateKey: DateKeySchema.optional(),
  status: ExamTimetableStatusSchema.optional(),
  suspendRegularClasses: z.boolean().optional(),
  blackoutVenues: z.boolean().optional(),
  blackoutEducators: z.boolean().optional(),
  scope: CalendarEventScopeSchema.optional(),
  scopeIds: z.array(z.string()).optional(),
  entries: z.array(ExamSessionEntrySchema).optional(),
});
export type UpdateExamTimetableInput = z.infer<typeof UpdateExamTimetableSchema>;

export const AutoArrangeExamTimetableSchema = z
  .object({
    academicYearId: z.string().min(1),
    termId: z.string().optional(),
    name: z.string().trim().min(2).max(120),
    examType: ExamTypeSchema.default('MID_SEM'),
    startDateKey: DateKeySchema,
    endDateKey: DateKeySchema,
    cohortIds: z.array(z.string().min(1)).min(1),
    courseIds: z.array(z.string().min(1)).optional(),
    shifts: z
      .array(ExamShiftSchema)
      .min(1)
      .default([{ label: 'Morning Shift', startTime: '10:00', endTime: '13:00' }]),
    maxExamsPerCohortPerDay: z.number().int().min(1).max(3).default(1),
    excludeHolidays: z.boolean().default(true),
    suspendRegularClasses: z.boolean().default(true),
    blackoutVenues: z.boolean().default(true),
    blackoutEducators: z.boolean().default(false),
  })
  .refine((d) => d.startDateKey <= d.endDateKey, {
    message: 'Exam startDateKey must be on or before endDateKey',
    path: ['endDateKey'],
  });
export type AutoArrangeExamTimetableInput = z.infer<typeof AutoArrangeExamTimetableSchema>;
