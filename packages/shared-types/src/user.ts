import { z } from 'zod';

export const UserRoleSchema = z.enum(['ADMIN', 'HOD', 'COORDINATOR', 'TEACHER', 'VIEWER']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserStatusSchema = z.enum(['ACTIVE', 'INVITED', 'SUSPENDED', 'DISABLED']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const PasswordComplexityRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]).{10,}$/;

export const UserSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().min(1, 'institutionId is required'),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  role: UserRoleSchema.default('COORDINATOR'),
  departmentId: z.string().optional(),
  educatorId: z.string().optional(),
  status: UserStatusSchema.default('ACTIVE'),
  mustChangePassword: z.boolean().default(false),
  emailVerified: z.boolean().default(false),
  passwordChangedAt: z.coerce.date().optional(),
  lastLoginAt: z.coerce.date().optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});

export type User = z.infer<typeof UserSchema>;

export const SignupRequestSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string()
    .min(10, 'Password must be at least 10 characters')
    .regex(
      PasswordComplexityRegex,
      'Password must contain at least 1 uppercase letter, 1 lowercase letter, 1 digit, and 1 special symbol'
    ),
  institutionName: z.string().trim().min(3, 'Institution name must be at least 3 characters').max(100),
  institutionCode: z.string().trim()
    .min(2, 'Institution code must be at least 2 characters')
    .max(10, 'Institution code cannot exceed 10 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'Institution code must be alphanumeric')
    .transform((v) => v.toUpperCase()),
});

export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
  institutionCode: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .transform((v) => v.toUpperCase())
    .optional(),
  deviceId: z.string().trim().min(4).max(64).optional(),
  deviceName: z.string().trim().max(100).optional(),
  platform: z.enum(['web', 'android', 'ios']).optional(),
  appVersion: z.string().trim().max(32).optional(),
});

export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const ForgotPasswordRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
});

export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z.object({
  token: z.string().min(1, 'Token is required'),
  newPassword: z.string()
    .min(10, 'Password must be at least 10 characters')
    .regex(
      PasswordComplexityRegex,
      'Password must contain at least 1 uppercase letter, 1 lowercase letter, 1 digit, and 1 special symbol'
    ),
});

export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

export const RefreshTokenPayloadSchema = z.object({
  _id: z.string().optional(),
  userId: z.string().min(1),
  institutionId: z.string().min(1),
  tokenHash: z.string().min(1),
  expiresAt: z.coerce.date(),
  revokedAt: z.coerce.date().optional(),
  replacedByTokenHash: z.string().optional(),
  ipAddress: z.string().optional(),
  userAgent: z.string().optional(),
  deviceId: z.string().max(64).optional(),
  deviceName: z.string().max(100).optional(),
  platform: z.enum(['web', 'android', 'ios']).optional(),
  appVersion: z.string().max(32).optional(),
  lastUsedAt: z.coerce.date().optional(),
  createdAt: z.coerce.date().optional(),
});

export type RefreshTokenPayload = z.infer<typeof RefreshTokenPayloadSchema>;

export const InviteUserRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  role: UserRoleSchema.default('COORDINATOR'),
  departmentId: z.string().optional(),
});

export type InviteUserRequest = z.infer<typeof InviteUserRequestSchema>;
