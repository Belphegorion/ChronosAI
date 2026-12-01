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
  ENABLE_DNS_MX_CHECK: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === true || v === 'true')),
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
