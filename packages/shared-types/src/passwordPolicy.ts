import { z } from 'zod';

export const MIN_TEACHER_PASSWORD_LENGTH = 10;
export const MAX_TEACHER_PASSWORD_LENGTH = 128;

/**
 * Curated high-frequency breached/common passwords blocklist (normalized lowercase).
 * Aligned with NIST SP 800-63B §5.1.1.2 (length + blocklist, NO arbitrary composition rules).
 */
export const COMMON_BREACHED_PASSWORDS = new Set<string>([
  '1234567890',
  '12345678901',
  '123456789012',
  '0987654321',
  '1111111111',
  '0000000000',
  'password12',
  'password123',
  'password1234',
  'password!1',
  'password@123',
  'passw0rd123',
  'qwerty1234',
  'qwerty12345',
  'qwertyuiop',
  'letmein123',
  'letmein1234',
  'welcome123',
  'welcome1234',
  'welcome@123',
  'admin12345',
  'admin@1234',
  'administrator',
  'iloveyou123',
  'sunshine12',
  'princess12',
  'football12',
  'baseball12',
  'dragon1234',
  'monkey1234',
  'trustno123',
  'abc1234567',
  'abcdefghij',
  'chronosai1',
  'chronosai123',
  'teacher123',
  'teacher1234',
  'faculty123',
  'faculty1234',
  'college123',
  'college1234',
  'university1',
  'changeme12',
  'changeme123',
  'temppass12',
  'temppass123',
  'default123',
  'pass123456',
  '1qaz2wsx3edc',
  'zaq12wsxcde3',
  'asdfghjkl;',
  'asdf123456',
]);

export interface TeacherPasswordContext {
  name?: string;
  email?: string;
  institutionCode?: string;
}

export interface PasswordStrengthResult {
  valid: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Very Weak' | 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
  reasons: string[];
}

export function isCommonBreachedPassword(password: string): boolean {
  const normalized = password.trim().toLowerCase();
  if (COMMON_BREACHED_PASSWORDS.has(normalized)) return true;
  // Also reject trivial single-character repetitions (e.g. "aaaaaaaaaa") or pure sequential digits
  if (/^(.)\1+$/.test(normalized)) return true;
  if ('01234567890123456789'.includes(normalized) || '98765432109876543210'.includes(normalized)) {
    return true;
  }
  return false;
}

export function validateTeacherPasswordContext(
  password: string,
  context: TeacherPasswordContext = {}
): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (password.length < MIN_TEACHER_PASSWORD_LENGTH) {
    reasons.push(`Password must be at least ${MIN_TEACHER_PASSWORD_LENGTH} characters long.`);
  }
  if (password.length > MAX_TEACHER_PASSWORD_LENGTH) {
    reasons.push(`Password cannot exceed ${MAX_TEACHER_PASSWORD_LENGTH} characters.`);
  }
  if (isCommonBreachedPassword(password)) {
    reasons.push('This password appears on common or breached password lists. Choose a unique passphrase.');
  }

  const lower = password.toLowerCase();
  if (context.email) {
    const localPart = context.email.split('@')[0]?.trim().toLowerCase();
    if (localPart && localPart.length >= 3 && lower.includes(localPart)) {
      reasons.push('Password should not contain your email username.');
    }
  }
  if (context.name) {
    const tokens = context.name
      .toLowerCase()
      .split(/[\s.,_-]+/)
      .filter((t) => t.length >= 3 && t !== 'dr' && t !== 'prof' && t !== 'mr' && t !== 'mrs' && t !== 'ms');
    for (const token of tokens) {
      if (lower.includes(token)) {
        reasons.push('Password should not contain your own name.');
        break;
      }
    }
  }
  if (context.institutionCode) {
    const code = context.institutionCode.trim().toLowerCase();
    if (code.length >= 3 && lower.includes(code)) {
      reasons.push('Password should not contain the institution code.');
    }
  }

  return { valid: reasons.length === 0, reasons };
}

export function evaluatePasswordStrength(
  password: string,
  context: TeacherPasswordContext = {}
): PasswordStrengthResult {
  if (!password) {
    return { valid: false, score: 0, label: 'Very Weak', reasons: ['Enter a password or passphrase.'] };
  }
  const check = validateTeacherPasswordContext(password, context);
  if (!check.valid) {
    return {
      valid: false,
      score: password.length < 8 ? 0 : 1,
      label: password.length < 8 ? 'Very Weak' : 'Weak',
      reasons: check.reasons,
    };
  }

  const uniqueChars = new Set(password).size;
  const wordCount = password.trim().split(/\s+/).filter(Boolean).length;
  let score: 0 | 1 | 2 | 3 | 4 = 2;
  if (password.length >= 16 || (password.length >= 13 && wordCount >= 3 && uniqueChars >= 8)) {
    score = 4;
  } else if (password.length >= 12 || uniqueChars >= 8) {
    score = 3;
  }

  const labels: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult['label']> = {
    0: 'Very Weak',
    1: 'Weak',
    2: 'Fair',
    3: 'Strong',
    4: 'Very Strong',
  };

  return { valid: true, score, label: labels[score], reasons: [] };
}

/**
 * NIST SP 800-63B Teacher Password Schema:
 * - Minimum 10 chars, maximum 128 chars
 * - Spaces and Unicode characters allowed
 * - NO arbitrary uppercase/digit/symbol composition regex
 * - Rejects common/breached passwords
 */
export const TeacherPasswordSchema = z
  .string()
  .min(MIN_TEACHER_PASSWORD_LENGTH, `Password must be at least ${MIN_TEACHER_PASSWORD_LENGTH} characters`)
  .max(MAX_TEACHER_PASSWORD_LENGTH, `Password cannot exceed ${MAX_TEACHER_PASSWORD_LENGTH} characters`)
  .refine((val) => !isCommonBreachedPassword(val), {
    message: 'This password is too common or appears on breached password lists. Choose a longer or more unique passphrase.',
  });

export const TeacherAccountModeSchema = z.enum([
  'NONE',
  'GENERATE_TEMP',
  'INVITE_LINK',
  'ADMIN_SET',
]);
export type TeacherAccountMode = z.infer<typeof TeacherAccountModeSchema>;

export const TeacherAccountProvisionEntrySchema = z
  .object({
    educatorId: z.string().optional(),
    employeeCode: z.string().trim().max(30).optional(),
    name: z.string().trim().min(2).max(100),
    departmentId: z.string().min(1),
    email: z
      .union([z.string().trim().toLowerCase().email('Invalid email address'), z.literal('')])
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    maxHoursPerDay: z.number().int().min(1).max(16).default(4),
    maxHoursPerWeek: z.number().int().min(1).max(80).default(18),
    accountMode: TeacherAccountModeSchema.default('NONE'),
    password: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.accountMode !== 'NONE' && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Email is required when creating a login account (or select Schedule-Only / Skip).',
        path: ['email'],
      });
    }
    if (data.accountMode === 'ADMIN_SET') {
      const pwRes = TeacherPasswordSchema.safeParse(data.password ?? '');
      if (!pwRes.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: pwRes.error.issues[0]?.message || 'Invalid teacher password',
          path: ['password'],
        });
      } else {
        const ctxCheck = validateTeacherPasswordContext(data.password!, {
          name: data.name,
          email: data.email,
        });
        if (!ctxCheck.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: ctxCheck.reasons[0],
            path: ['password'],
          });
        }
      }
    }
  });
export type TeacherAccountProvisionEntry = z.infer<typeof TeacherAccountProvisionEntrySchema>;

export const BulkTeacherProvisionRequestSchema = z.object({
  teachers: z.array(TeacherAccountProvisionEntrySchema).min(1).max(500),
  skipAccounts: z.boolean().default(false),
});

export const TeacherResetPasswordRequestSchema = z
  .object({
    mode: z.enum(['GENERATE_TEMP', 'INVITE_LINK', 'ADMIN_SET']),
    newPassword: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'ADMIN_SET') {
      const res = TeacherPasswordSchema.safeParse(data.newPassword ?? '');
      if (!res.success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: res.error.issues[0]?.message || 'Invalid password',
          path: ['newPassword'],
        });
      }
    }
  });

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: TeacherPasswordSchema,
});
