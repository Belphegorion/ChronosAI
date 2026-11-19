import { z } from 'zod';

export const FeasibilityReportSchema = z.object({
  isFeasible: z.boolean(),
  cohortCapacityDeficits: z.array(z.object({
    cohortId: z.string(),
    cohortCode: z.string(),
    requiredSlots: z.number().int().nonnegative(),
    availableSlots: z.number().int().nonnegative(),
    deficit: z.number().int().positive(),
  })).default([]),
  educatorWorkloadDeficits: z.array(z.object({
    educatorId: z.string(),
    educatorName: z.string(),
    assignedSlots: z.number().int().nonnegative(),
    maxSlots: z.number().int().nonnegative(),
    excess: z.number().int().positive(),
  })).default([]),
  venueDemandDeficits: z.array(z.object({
    venueTypeId: z.string(),
    venueTypeName: z.string(),
    demandSlots: z.number().int().nonnegative(),
    supplySlots: z.number().int().nonnegative(),
    deficit: z.number().int().positive(),
  })).default([]),
  messages: z.array(z.string()).default([]),
});

export type FeasibilityReport = z.infer<typeof FeasibilityReportSchema>;
