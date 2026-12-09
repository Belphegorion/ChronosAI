import rateLimit from 'express-rate-limit';
import type { EnvConfig } from '@chronosai/shared-types';

export interface RateLimiterOptions {
  loginMax?: number;
  signupMax?: number;
  inviteMax?: number;
  importMax?: number;
  enableInTest?: boolean;
}

export function createImportRateLimiter(config: EnvConfig, options?: RateLimiterOptions) {
  const isTest = config.NODE_ENV === 'test';
  const shouldSkip = isTest && !options?.enableInTest;

  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options?.importMax ?? (isTest ? 10000 : 30),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Too many CSV import requests. Please try again later.',
    },
    skip: () => shouldSkip,
  });
}

export function createAuthRateLimiters(config: EnvConfig, options?: RateLimiterOptions) {
  const isTest = config.NODE_ENV === 'test';
  const shouldSkip = isTest && !options?.enableInTest;

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: options?.loginMax ?? (isTest ? 10000 : 10),  // 10 requests per 15 min per IP in dev/prod
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Too many login attempts. Please try again later.',
    },
    skip: () => shouldSkip,
  });

  const signupLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options?.signupMax ?? (isTest ? 10000 : 5),   // 5 registrations per 15 min per IP in dev/prod
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Too many accounts created from this IP. Please try again later.',
    },
    skip: () => shouldSkip,
  });

  const inviteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options?.inviteMax ?? (isTest ? 10000 : 20),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Too many user invitations sent. Please try again later.',
    },
    skip: () => shouldSkip,
  });

  return { loginLimiter, signupLimiter, inviteLimiter };
}

export function createAiAssistRateLimiter(config: EnvConfig, options?: RateLimiterOptions) {
  const isTest = config.NODE_ENV === 'test';
  const shouldSkip = isTest && !options?.enableInTest;

  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options?.importMax ?? (isTest ? 10000 : 25),
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req: any) => `${req.user?.institutionId || req.ip || 'anon'}`,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'AI constraint assistant rate limit exceeded. Please wait before submitting more rules.',
    },
    skip: () => shouldSkip,
  });
}

export function createIcsFeedRateLimiter(config: EnvConfig, options?: RateLimiterOptions) {
  const isTest = config.NODE_ENV === 'test';
  const shouldSkip = isTest && !options?.enableInTest;

  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: options?.importMax ?? (isTest ? 10000 : 120),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      type: 'https://chronosai.internal/errors/too-many-requests',
      title: 'Too Many Requests',
      status: 429,
      detail: 'Calendar feed rate limit exceeded. Please retry later.',
    },
    skip: () => shouldSkip,
  });
}
