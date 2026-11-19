import { z } from 'zod';

export const RuleTypeSchema = z.enum([
  'CONTIGUOUS_BLOCK',
  'TEMPORAL_BLACKOUT',
  'WEEKLY_QUOTA',
  'DAILY_DISPERSION',
  'PREFERRED_TIMESLOT',
]);

export type RuleType = z.infer<typeof RuleTypeSchema>;

export const DynamicHODRuleSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  departmentId: z.string().min(1, 'departmentId is required'),
  name: z.string().trim().min(2, 'Rule name must be at least 2 characters').max(100),
  ruleType: RuleTypeSchema,
  courseOfferingId: z.string().optional(),
  educatorId: z.string().optional(),
  targetDay: z.number().int().min(1).max(7).optional(),
  targetSlot: z.number().int().min(0).max(15).optional(),
  targetDuration: z.number().int().min(1).max(8).optional(),
  quotaCount: z.number().int().min(1).max(40).optional(),
  isHard: z.boolean().default(true),
  weight: z.number().min(1).max(100).default(100),
  active: z.boolean().default(true),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type DynamicHODRule = z.infer<typeof DynamicHODRuleSchema>;
