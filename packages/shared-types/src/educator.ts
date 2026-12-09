import { z } from 'zod';
import { UnavailableSlotSchema } from './venue.js';

export const EducatorSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  employeeCode: z.string().trim().min(1, 'Employee code is required').max(30).toUpperCase(),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z
    .union([
      z.string().trim().toLowerCase().email('Invalid educator email address'),
      z.literal(''),
    ])
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  departmentId: z.string().min(1, 'departmentId is required'),
  userId: z.string().optional(),
  sourceImportSessionId: z.string().optional(),
  qualifiedCourseIds: z.array(z.string()).default([]),
  employmentType: z.enum(['PERMANENT', 'CONTRACT', 'VISITING', 'ADJUNCT']).default('PERMANENT'),
  designation: z.string().trim().max(80).optional(),
  joiningDate: z.coerce.date().optional(),
  leaveEligible: z.boolean().default(true),
  icsFeedEnabled: z.boolean().default(false),
  maxHoursPerDay: z.number().int().min(1, 'maxHoursPerDay must be at least 1').max(16, 'maxHoursPerDay cannot exceed 16').default(4),
  maxHoursPerWeek: z.number().int().min(1, 'maxHoursPerWeek must be at least 1').max(80, 'maxHoursPerWeek cannot exceed 80').default(18),
  unavailableSlots: z.array(UnavailableSlotSchema).default([]),
  preferredSlots: z.array(UnavailableSlotSchema).default([]),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
}).refine((data) => data.maxHoursPerDay <= data.maxHoursPerWeek, {
  message: 'maxHoursPerDay cannot be greater than maxHoursPerWeek',
  path: ['maxHoursPerDay'],
});

export type Educator = z.infer<typeof EducatorSchema>;
