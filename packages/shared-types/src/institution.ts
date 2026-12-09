import { z } from 'zod';
import { TimeConfigSchema } from './timeConfig.js';
import { WorkingWeekConfigSchema } from './workingWeek.js';
import { InstitutionLeaveSettingsSchema } from './leave.js';

export const TerminologySchema = z.object({
  educator: z.string().min(1).default('Faculty'),
  cohort: z.string().min(1).default('Section'),
  venue: z.string().min(1).default('Classroom'),
});

export type Terminology = z.infer<typeof TerminologySchema>;

export const SignatorySchema = z.object({
  role: z.string().min(1, 'Signatory role is required').max(100),
  name: z.string().min(1, 'Signatory name is required').max(100),
  title: z.string().min(1, 'Signatory title is required').max(100),
});

export type Signatory = z.infer<typeof SignatorySchema>;

export const OnboardingStatusSchema = z.enum([
  'step_1',
  'step_2',
  'step_3',
  'step_4',
  'step_5',
  'step_6',
  'step_7',
  'step_8',
  'complete',
]);

export type OnboardingStatus = z.infer<typeof OnboardingStatusSchema>;

export const AcademicTermSchema = z.enum(['ODD', 'EVEN', 'ANNUAL', 'SUMMER']);
export type AcademicTerm = z.infer<typeof AcademicTermSchema>;

export const InstitutionSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  name: z.string().min(3, 'Institution name must be at least 3 characters').max(100),
  code: z.string()
    .min(2, 'Code must be at least 2 characters')
    .max(10, 'Code cannot exceed 10 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'Code must contain only alphanumeric characters, dashes, or underscores')
    .transform((val) => val.toUpperCase()),
  slug: z.string()
    .min(2, 'Slug must be at least 2 characters')
    .max(100)
    .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase alphanumeric with hyphens'),
  logoUrl: z.string().max(3000000).optional().or(z.literal('')),
  address: z.string().max(250).optional(),
  timezone: z.string().min(1).default('Asia/Kolkata'),
  academicYear: z.string().min(4).max(20).default('2026-2027'),
  term: AcademicTermSchema.default('ODD'),
  timeConfig: TimeConfigSchema,
  workingWeekConfig: WorkingWeekConfigSchema.optional(),
  leaveSettings: InstitutionLeaveSettingsSchema.optional(),
  terminology: TerminologySchema.default({
    educator: 'Faculty',
    cohort: 'Section',
    venue: 'Classroom',
  }),
  signatories: z.array(SignatorySchema).default([]),
  onboarding: z.object({
    status: OnboardingStatusSchema.default('step_1'),
    completedAt: z.coerce.date().optional(),
    draftData: z.record(z.string(), z.any()).default({}),
  }).default({ status: 'step_1', draftData: {} }),
  isDemo: z.boolean().default(false).optional(),
  expiresAt: z.coerce.date().optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Institution = z.infer<typeof InstitutionSchema>;
