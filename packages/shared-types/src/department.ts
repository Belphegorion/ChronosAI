import { z } from 'zod';

export const DepartmentSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(100),
  code: z.string().trim().min(2, 'Department code must be at least 2 characters').max(20).toUpperCase(),
  hodName: z.string().trim().max(100).optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Department = z.infer<typeof DepartmentSchema>;

export const ProgramSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  departmentId: z.string().min(1, 'departmentId is required'),
  name: z.string().trim().min(2, 'Program name must be at least 2 characters').max(100),
  code: z.string().trim().min(2, 'Program code must be at least 2 characters').max(20).toUpperCase(),
  durationYears: z.number().int().min(1, 'Duration must be at least 1 year').max(10, 'Duration cannot exceed 10 years').default(4),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Program = z.infer<typeof ProgramSchema>;
