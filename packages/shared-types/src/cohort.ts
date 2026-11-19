import { z } from 'zod';

export const CohortSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  programId: z.string().min(1, 'programId is required'),
  departmentId: z.string().min(1, 'departmentId is required'),
  code: z.string().trim().min(2, 'Cohort code must be at least 2 characters').max(30).toUpperCase(),
  name: z.string().trim().min(2, 'Cohort name must be at least 2 characters').max(100),
  academicYear: z.number().int().min(1, 'Academic year must be at least 1').max(10),
  semester: z.number().int().min(1, 'Semester must be at least 1').max(20),
  section: z.string().trim().min(1, 'Section is required').max(10).toUpperCase(),
  headcount: z.number().int().min(1, 'Headcount must be at least 1 student').max(1000, 'Headcount cannot exceed 1000'),
  baseVenueId: z.string().optional(),
  advisorName: z.string().trim().max(100).optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Cohort = z.infer<typeof CohortSchema>;

export const StudentGroupSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  cohortId: z.string().min(1, 'cohortId is required'),
  code: z.string().trim().min(1, 'Group code is required').max(30).toUpperCase(),
  name: z.string().trim().min(1, 'Group name is required').max(100),
  headcount: z.number().int().min(1, 'Headcount must be at least 1 student').max(1000),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type StudentGroup = z.infer<typeof StudentGroupSchema>;
