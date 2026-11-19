import rateLimit from 'express-rate-limit';
import type { EnvConfig } from '@chronosai/shared-types';

export function createAuthRateLimiters(config: EnvConfig) {
  const isTest = config.NODE_ENV === 'test';

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: isTest ? 10000 : 10,  // 10 requests per 15 min per IP in dev/prod
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Too many login attempts. Please try again later.',
    },
    skip: () => isTest,
  });

  const signupLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: isTest ? 10000 : 5,   // 5 registrations per 15 min per IP in dev/prod
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Too many accounts created from this IP. Please try again later.',
    },
    skip: () => isTest,
  });

  return { loginLimiter, signupLimiter };
}
