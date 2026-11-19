import { z } from 'zod';

export const CourseTypeSchema = z.enum(['THEORY', 'LAB', 'TUTORIAL', 'ELECTIVE']);
export type CourseType = z.infer<typeof CourseTypeSchema>;

export const CourseSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  departmentId: z.string().min(1, 'departmentId is required'),
  code: z.string().trim().min(1, 'Course code is required').max(30).toUpperCase(),
  name: z.string().trim().min(2, 'Course name must be at least 2 characters').max(100),
  type: CourseTypeSchema.default('THEORY'),
  lectureHours: z.number().int().min(0, 'Lecture hours must be non-negative').default(3),
  tutorialHours: z.number().int().min(0, 'Tutorial hours must be non-negative').default(0),
  practicalHours: z.number().int().min(0, 'Practical hours must be non-negative').default(0),
  requiredVenueTypeId: z.string().optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type Course = z.infer<typeof CourseSchema>;

export const ElectiveBasketSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  departmentId: z.string().min(1, 'departmentId is required'),
  code: z.string().trim().min(1, 'Elective basket code is required').max(30).toUpperCase(),
  name: z.string().trim().min(2, 'Elective basket name must be at least 2 characters').max(100),
  courseIds: z.array(z.string()).min(1, 'Elective basket must contain at least 1 course'),
  cohortIds: z.array(z.string()).min(1, 'Elective basket must target at least 1 cohort'),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type ElectiveBasket = z.infer<typeof ElectiveBasketSchema>;

export const CourseOfferingSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  courseId: z.string().min(1, 'courseId is required'),
  cohortId: z.string().min(1, 'cohortId is required'),
  educatorId: z.string().min(1, 'educatorId is required'),
  studentGroupId: z.string().optional(),
  electiveBasketId: z.string().optional(),
  sessionsPerWeek: z.number().int().min(1, 'Must schedule at least 1 session per week').max(40),
  sessionDurationSlots: z.number().int().min(1, 'Session duration must be at least 1 slot').max(8, 'Session duration cannot exceed 8 slots').default(1),
  requiredVenueTypeId: z.string().min(1, 'requiredVenueTypeId is required'),
  pinnedVenueId: z.string().optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type CourseOffering = z.infer<typeof CourseOfferingSchema>;
