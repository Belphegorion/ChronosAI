import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { Department, Educator, Institution, User } from '../src/models/index.js';
import { clearMemorySessionCacheForTest } from '../src/services/sessionAuthCacheService.js';
import { hashPassword } from '../src/utils/crypto.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';

describe('BE-05, BE-06 & BE-12: Auth Token Revocation, XFF Rate Limit Defense & Debug Token Gating', () => {
  const baseConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5035,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_auth_hardening',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-auth-hardening-access-secret-32c',
    JWT_REFRESH_SECRET: 'test-auth-hardening-refresh-secret-32',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
    IMPORT_RETENTION_DAYS: 90,
    LEAVE_STORAGE_PROVIDER: 'local',
    TRUST_PROXY: false,
    EXPOSE_DEBUG_TOKENS: false,
    ENABLE_DNS_MX_CHECK: false,
  };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(baseConfig.MONGODB_URI);
    }
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    clearMemorySessionCacheForTest();
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  async function seedAuthUsers() {
    const inst = await Institution.create({
      name: 'Auth Hardening University',
      code: 'AHU',
      slug: 'ahu-univ',
      onboarding: { status: 'complete' },
    });

    return TenantContext.run(inst._id.toString(), async () => {
      const dept = await Department.create({
        institutionId: inst._id,
        name: 'CSE',
        code: 'CSE',
      });
      const ed = await Educator.create({
        institutionId: inst._id,
        departmentId: dept._id,
        name: 'Prof. Session Target',
        email: 'teacher@ahu.edu',
        employeeCode: 'AHU-1',
        designation: 'Lecturer',
      });

      const pwHash = await hashPassword('InitialStrong#2026');
      const adminUser = await User.create({
        institutionId: inst._id,
        email: 'admin@ahu.edu',
        passwordHash: pwHash,
        name: 'Admin AHU',
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerified: true,
      });
      const teacherUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        educatorId: ed._id,
        email: 'teacher@ahu.edu',
        passwordHash: pwHash,
        name: 'Prof. Session Target',
        role: 'TEACHER',
        status: 'ACTIVE',
        emailVerified: true,
      });
      ed.userId = teacherUser._id;
      await ed.save();

      return {
        institutionId: inst._id.toString(),
        educatorId: ed._id.toString(),
        adminEmail: adminUser.email,
        teacherEmail: teacherUser.email,
      };
    });
  }

  it('BE-05: immediately invalidates stale 15m Access JWTs upon password change and user suspension', async () => {
    const fix = await seedAuthUsers();
    const app = createApp(baseConfig);

    // Login as teacher (mobile bearer mode returns accessToken directly)
    const loginT = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Platform', 'mobile')
      .send({
        institutionCode: 'AHU',
        email: fix.teacherEmail,
        password: 'InitialStrong#2026',
      })
      .expect(200);
    const oldTeacherJwt = loginT.body.tokens.accessToken;

    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldTeacherJwt}`)
      .expect(200);

    // 1. Rotate password via /auth/change-password -> old JWT must fail immediately (401), new JWT works (200)
    const chg = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldTeacherJwt}`)
      .set('X-Client-Platform', 'mobile')
      .send({
        currentPassword: 'InitialStrong#2026',
        newPassword: 'crystal river summer cloud',
      })
      .expect(200);
    const freshTeacherJwt = chg.body.tokens.accessToken;

    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldTeacherJwt}`)
      .expect(401);

    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${freshTeacherJwt}`)
      .expect(200);

    // 2. Admin suspends teacher -> freshTeacherJwt must fail immediately (401)
    const loginA = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Platform', 'mobile')
      .send({
        institutionCode: 'AHU',
        email: fix.adminEmail,
        password: 'InitialStrong#2026',
      })
      .expect(200);
    const adminJwt = loginA.body.tokens.accessToken;

    await request(app)
      .patch(`/api/v1/teachers/${fix.educatorId}/status`)
      .set('Authorization', `Bearer ${adminJwt}`)
      .send({ status: 'SUSPENDED' })
      .expect(200);

    await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${freshTeacherJwt}`)
      .expect(401);
  });

  it('BE-06: blocks X-Forwarded-For IP spoofing by default and enforces account-scoped throttling even behind proxy', async () => {
    await seedAuthUsers();

    // Default TRUST_PROXY=false ignores spoofed X-Forwarded-For headers
    const directApp = createApp(baseConfig, undefined, { authMaxRequests: 3 });
    expect(directApp.get('trust proxy')).toBe(false);

    const directStatuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await request(directApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `198.51.100.${i + 10}`)
        .send({
          institutionCode: 'AHU',
          email: `spray${i}@ahu.edu`,
          password: 'WrongPassword!123',
        });
      directStatuses.push(r.status);
    }
    expect(directStatuses).toEqual([401, 401, 401, 429, 429]);

    // Even with TRUST_PROXY=1 and rotating XFF IPs, accountLoginLimiter stops brute-forcing the same account
    const proxiedApp = createApp({ ...baseConfig, TRUST_PROXY: 1 }, undefined, {
      authMaxRequests: 3,
    });
    expect(proxiedApp.get('trust proxy')).toBe(1);

    const acctStatuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await request(proxiedApp)
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `203.0.113.${i + 1}`)
        .send({
          institutionCode: 'AHU',
          email: 'teacher@ahu.edu',
          password: 'WrongPassword!123',
        });
      acctStatuses.push(r.status);
    }
    expect(acctStatuses).toEqual([401, 401, 401, 429, 429]);
  });

  it('BE-12: never exposes debugResetToken or debugInviteToken in non-test environments or when EXPOSE_DEBUG_TOKENS is false', async () => {
    const fix = await seedAuthUsers();
    const prevEnvFlag = process.env.EXPOSE_DEBUG_TOKENS;

    try {
      process.env.EXPOSE_DEBUG_TOKENS = 'false';

      // Case A: NODE_ENV='test' without EXPOSE_DEBUG_TOKENS=true
      const testQuietApp = createApp({ ...baseConfig, EXPOSE_DEBUG_TOKENS: false });
      const fpValid = await request(testQuietApp)
        .post('/api/v1/auth/forgot-password')
        .send({ email: fix.teacherEmail })
        .expect(200);
      const fpUnknown = await request(testQuietApp)
        .post('/api/v1/auth/forgot-password')
        .send({ email: 'nobody@ahu.edu' })
        .expect(200);

      expect(fpValid.body).toEqual(fpUnknown.body);
      expect(fpValid.body.debugResetToken).toBeUndefined();

      // Case B: NODE_ENV='development' EVEN IF EXPOSE_DEBUG_TOKENS=true -> strictly suppressed!
      process.env.EXPOSE_DEBUG_TOKENS = 'true';
      const devApp = createApp({
        ...baseConfig,
        NODE_ENV: 'development',
        EXPOSE_DEBUG_TOKENS: true,
      });

      const devFp = await request(devApp)
        .post('/api/v1/auth/forgot-password')
        .send({ email: fix.teacherEmail })
        .expect(200);
      expect(devFp.body.debugResetToken).toBeUndefined();

      const adminLogin = await request(devApp)
        .post('/api/v1/auth/login')
        .set('X-Client-Platform', 'mobile')
        .send({
          institutionCode: 'AHU',
          email: fix.adminEmail,
          password: 'InitialStrong#2026',
        })
        .expect(200);

      const invRes = await request(devApp)
        .post('/api/v1/auth/invite')
        .set('Authorization', `Bearer ${adminLogin.body.tokens.accessToken}`)
        .send({
          name: 'Staging Invite Probe',
          email: 'staging.probe@gmail.com',
          role: 'COORDINATOR',
        })
        .expect(201);
      expect(invRes.body.debugInviteToken).toBeUndefined();
    } finally {
      if (prevEnvFlag === undefined) {
        delete process.env.EXPOSE_DEBUG_TOKENS;
      } else {
        process.env.EXPOSE_DEBUG_TOKENS = prevEnvFlag;
      }
    }
  });
});
