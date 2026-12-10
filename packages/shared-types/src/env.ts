import { z } from 'zod';

export const EnvConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required').regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required').regex(/^rediss?:\/\//, 'REDIS_URL must start with redis:// or rediss://'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters for security'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters for security'),
  CLIENT_URL: z.string().url('CLIENT_URL must be a valid URL'),
  SOLVER_URL: z.string().url('SOLVER_URL must be a valid URL'),
  GEMINI_API_KEY: z.string().optional().or(z.literal('')),
  IMPORT_STORAGE_DIR: z.string().optional(),
  IMPORT_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  LEAVE_STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  LEAVE_STORAGE_DIR: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  FCM_PROJECT_ID: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  ENABLE_DNS_MX_CHECK: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (typeof v === 'boolean') return v;
      const trimmed = v.trim().toLowerCase();
      if (trimmed === '') return undefined;
      if (trimmed === 'true' || trimmed === '1') return true;
      if (trimmed === 'false' || trimmed === '0') return false;
      return undefined;
    }),
  TRUST_PROXY: z
    .union([z.boolean(), z.number().int().min(0), z.string()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === '') return false;
      if (typeof val === 'boolean' || typeof val === 'number') return val;
      const trimmed = val.trim().toLowerCase();
      if (trimmed === 'true') return true;
      if (trimmed === 'false' || trimmed === '0') return false;
      if (/^\d+$/.test(trimmed)) return Number(trimmed);
      return val.trim();
    }),
  EXPOSE_DEBUG_TOKENS: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export type EnvConfig = z.infer<typeof EnvConfigSchema>;

export class EnvironmentValidationError extends Error {
  public readonly errors: Record<string, string[]>;

  constructor(errors: Record<string, string[]>) {
    const formatted = Object.entries(errors)
      .map(([k, msgs]) => `  - ${k}: ${msgs.join(', ')}`)
      .join('\n');
    super(`[FATAL] Environment Configuration Validation Failed:\n${formatted}\n\nPlease check your .env file against .env.example.`);
    this.name = 'EnvironmentValidationError';
    this.errors = errors;
  }
}

export function validateEnv(rawEnv: Record<string, any> = process.env): EnvConfig {
  const result = EnvConfigSchema.safeParse(rawEnv);
  if (!result.success) {
    const errorMap = result.error.flatten().fieldErrors;
    throw new EnvironmentValidationError(errorMap);
  }
  return result.data;
}
