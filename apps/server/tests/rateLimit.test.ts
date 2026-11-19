import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';

describe('Auth Rate Limiting Suite', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5005,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_ratelimit',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'ratelimit-jwt-access-secret-32-chars-long!',
    JWT_REFRESH_SECRET: 'ratelimit-jwt-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  // Instantiate app with test rate limits enabled
  const app = createApp(testConfig, undefined, {
    loginMax: 3,
    signupMax: 2,
    enableInTest: true,
  });

  it('enforces rate limiting on /api/auth/login after 3 requests (asserts 429 Too Many Requests)', async () => {
    // 3 allowed attempts
    for (let i = 0; i < 3; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'bad@login.edu', password: 'WrongPassword123!' });
      expect([400, 401]).toContain(res.status);
    }

    // 4th attempt must be throttled
    const throttledRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bad@login.edu', password: 'WrongPassword123!' });

    expect(throttledRes.status).toBe(429);
    expect(throttledRes.body.type).toBe('https://chronosai.internal/errors/too-many-requests');
    expect(throttledRes.body.title).toBe('Too Many Requests');
    expect(throttledRes.body.detail).toContain('Too many login attempts');
  });

  it('enforces rate limiting on /api/auth/signup after 2 requests (asserts 429 Too Many Requests)', async () => {
    // 2 allowed attempts
    for (let i = 0; i < 2; i++) {
      const res = await request(app)
        .post('/api/auth/signup')
        .send({ invalid: 'payload' });
      expect(res.status).toBe(400);
    }

    // 3rd attempt must be throttled
    const throttledRes = await request(app)
      .post('/api/auth/signup')
      .send({ invalid: 'payload' });

    expect(throttledRes.status).toBe(429);
    expect(throttledRes.body.type).toBe('https://chronosai.internal/errors/too-many-requests');
    expect(throttledRes.body.title).toBe('Too Many Requests');
    expect(throttledRes.body.detail).toContain('Too many accounts created');
  });
});
