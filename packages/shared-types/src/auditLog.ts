import { z } from 'zod';

export const AuditActionSchema = z.enum([
  'SOLVE_TRIGGERED',
  'TIMETABLE_PUBLISHED',
  'RULE_CREATED',
  'SESSION_OVERRIDE',
  'CSV_IMPORT',
  'USER_LOGIN',
  'USER_INVITED',
  'ACADEMIC_YEAR_SAVED',
  'CALENDAR_EVENT_CHANGED',
  'CALENDAR_IMPORTED',
  'EXAM_TIMETABLE_SAVED',
  'IMPORT_STARTED',
  'IMPORT_COMMITTED',
  'IMPORT_ROLLED_BACK',
  'TEACHER_ACCOUNT_CREATED',
  'TEACHER_PASSWORD_RESET',
  'USER_ROLE_CHANGED',
]);

export type AuditAction = z.infer<typeof AuditActionSchema>;

export const AuditLogSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  userId: z.string().min(1, 'userId is required'),
  action: AuditActionSchema,
  resourceType: z.string().min(1),
  resourceId: z.string().optional(),
  diff: z.record(z.string(), z.any()).optional(),
  ipAddress: z.string().optional(),
  userAgent: z.string().optional(),
  timestamp: z.coerce.date().default(() => new Date()),
});

export type AuditLog = z.infer<typeof AuditLogSchema>;
