import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  AppVersionPolicy,
  Department,
  Educator,
  Institution,
  User,
} from '../src/models/index.js';
import {
  compareSemver,
  invalidateAppVersionPolicyCache,
} from '../src/middleware/appVersionMiddleware.js';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_be11';

const config: EnvConfig = {
  NODE_ENV: 'test',
  PORT: 0,
  MONGODB_URI,
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'be11-test-access-secret-minimum-32-chars',
  JWT_REFRESH_SECRET: 'be11-test-refresh-secret-minimum-32-chars',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
  IMPORT_RETENTION_DAYS: 90,
  LEAVE_STORAGE_PROVIDER: 'local',
  LEAVE_STORAGE_DIR: './tmp_be11_leave',
  ENABLE_DNS_MX_CHECK: false,
  TRUST_PROXY: false,
  EXPOSE_DEBUG_TOKENS: 'true',
};

describe('BE-11: Mobile AppVersionPolicy Enforcement & Admin CRUD', () => {
  let app: ReturnType<typeof createApp>;
  let adminJwt = '';
  let teacherJwt = '';

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(MONGODB_URI);
    }
    app = createApp(config);
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db!.dropDatabase();
    invalidateAppVersionPolicyCache();
    await AppVersionPolicy.syncIndexes();

    const inst = await Institution.create({
      name: 'Mobile Policy College',
      code: 'MPC1',
      slug: `mpc1-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
    });
    const dept = await Department.create({
      institutionId: inst._id,
      code: 'CSE',
      name: 'CS',
    });
    const educator = await Educator.create({
      institutionId: inst._id,
      departmentId: dept._id,
      employeeCode: 'FAC-11',
      name: 'Prof. Mobile',
      email: 'mobile@mpc.edu',
    });
    const adminUser = await User.create({
      institutionId: inst._id,
      name: 'Admin MPC',
      email: 'admin@mpc.edu',
      passwordHash: 'not-used',
      role: 'ADMIN',
      emailVerified: true,
      status: 'ACTIVE',
      tokenVersion: 0,
    });
    const teacherUser = await User.create({
      institutionId: inst._id,
      name: 'Teacher MPC',
      email: 'teacher@mpc.edu',
      passwordHash: 'not-used',
      role: 'TEACHER',
      departmentId: dept._id,
      educatorId: educator._id,
      emailVerified: true,
      status: 'ACTIVE',
      tokenVersion: 0,
    });

    adminJwt = jwt.sign(
      {
        userId: adminUser._id.toString(),
        institutionId: inst._id.toString(),
        role: 'ADMIN',
        emailVerified: true,
        tokenVersion: 0,
      },
      config.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );
    teacherJwt = jwt.sign(
      {
        userId: teacherUser._id.toString(),
        institutionId: inst._id.toString(),
        role: 'TEACHER',
        departmentId: dept._id.toString(),
        educatorId: educator._id.toString(),
        emailVerified: true,
        tokenVersion: 0,
      },
      config.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );
  });

  it('compares semver tuples accurately', () => {
    expect(compareSemver('0.0.1', '0.1.0')).toBe(-1);
    expect(compareSemver('0.5.0', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('1.10', '1.2.5')).toBe(1);
  });

  it('enforces 426 Upgrade Required and X-App-Update-Recommended headers against baseline & persisted policies', async () => {
    // 0.0.1 < default min 0.1.0 -> 426 Upgrade Required
    const blocked = await request(app)
      .get('/api/v1/teacher/me/bootstrap')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .set('X-Client-Platform', 'android')
      .set('X-App-Version', '0.0.1');
    expect(blocked.status).toBe(426);
    expect(blocked.headers['x-app-update-required']).toBe('true');
    expect(blocked.body.status).toBe(426);

    // 0.5.0 >= min 0.1.0, < rec 1.0.0 -> 200 OK with X-App-Update-Recommended: true
    const softWarn = await request(app)
      .get('/api/v1/teacher/me/bootstrap')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .set('X-Client-Platform', 'android')
      .set('X-App-Version', '0.5.0');
    expect(softWarn.status).toBe(200);
    expect(softWarn.headers['x-app-update-recommended']).toBe('true');
    expect(softWarn.headers['x-app-recommended-version']).toBe('1.0.0');

    // 1.0.0 >= recommended -> 200 OK without update warning header
    const current = await request(app)
      .get('/api/v1/teacher/me/bootstrap')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .set('X-Client-Platform', 'android')
      .set('X-App-Version', '1.0.0');
    expect(current.status).toBe(200);
    expect(current.headers['x-app-update-recommended']).toBeUndefined();
  });

  it('allows ADMIN CRUD on /api/v1/system/app-versions and rejects non-admin & invalid policies', async () => {
    const denied = await request(app)
      .put('/api/v1/system/app-versions/ios')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .send({ minSupportedVersion: '1.2.0', recommendedVersion: '1.5.0' });
    expect(denied.status).toBe(403);

    const invalidOrder = await request(app)
      .put('/api/v1/system/app-versions/ios')
      .set('Authorization', `Bearer ${adminJwt}`)
      .send({ minSupportedVersion: '2.0.0', recommendedVersion: '1.5.0' });
    expect(invalidOrder.status).toBe(422);

    const updated = await request(app)
      .put('/api/v1/system/app-versions/ios')
      .set('Authorization', `Bearer ${adminJwt}`)
      .send({
        minSupportedVersion: '1.2.0',
        recommendedVersion: '1.5.0',
        updateUrl: 'https://apps.apple.com/app/id0000000',
        message: 'Upgrade to 1.5.0 for instant leave push alerts.',
      });
    expect(updated.status).toBe(200);
    expect(updated.body.policy.minSupportedVersion).toBe('1.2.0');

    // Now iOS 1.1.0 is rejected 426, while iOS 1.3.0 receives soft update header
    const iosBlocked = await request(app)
      .get('/api/v1/teacher/me/bootstrap')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .set('X-Client-Platform', 'ios')
      .set('X-App-Version', '1.1.0');
    expect(iosBlocked.status).toBe(426);
    expect(iosBlocked.body.updateUrl).toBe('https://apps.apple.com/app/id0000000');

    const iosSoft = await request(app)
      .get('/api/v1/teacher/me/bootstrap')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .set('X-Client-Platform', 'ios')
      .set('X-App-Version', '1.3.0');
    expect(iosSoft.status).toBe(200);
    expect(iosSoft.headers['x-app-update-recommended']).toBe('true');

    // Verify Unicode punctuation & newlines in policy.message do not trigger ERR_INVALID_CHAR 500
    await request(app)
      .put('/api/v1/system/app-versions/ios')
      .set('Authorization', `Bearer ${adminJwt}`)
      .send({
        minSupportedVersion: '1.2.0',
        recommendedVersion: '1.5.0',
        updateUrl: 'https://apps.apple.com/app/id0000000',
        message: 'Upgrade available — please update\nfor instant push alerts 🚀',
      })
      .expect(200);

    const iosUnicodeSoft = await request(app)
      .get('/api/v1/teacher/me/bootstrap')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .set('X-Client-Platform', 'ios')
      .set('X-App-Version', '1.3.0');
    expect(iosUnicodeSoft.status).toBe(200);
    expect(iosUnicodeSoft.headers['x-app-update-recommended']).toBe('true');
    expect(iosUnicodeSoft.headers['x-app-update-message']).toContain('Upgrade available');

    const listRes = await request(app).get('/api/v1/system/app-versions');
    expect(listRes.status).toBe(200);
    expect(listRes.body.policies.find((p: any) => p.platform === 'IOS')?.isDefault).toBe(false);

    const delRes = await request(app)
      .delete('/api/v1/system/app-versions/ios')
      .set('Authorization', `Bearer ${adminJwt}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
  });
});
