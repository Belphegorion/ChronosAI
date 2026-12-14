import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  AcademicYear,
  Department,
  Educator,
  Institution,
  Term,
  User,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_mob09_cal';

const config: EnvConfig = {
  NODE_ENV: 'test',
  PORT: 0,
  MONGODB_URI,
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'mob09-test-access-secret-minimum-32-chars',
  JWT_REFRESH_SECRET: 'mob09-test-refresh-secret-minimum-32-chars',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
  ENABLE_DNS_MX_CHECK: false,
  TRUST_PROXY: false,
};

describe('MOB-09: Teacher Calendar Default Range Covers Full 12-Month Academic Year', () => {
  const app = createApp(config);
  let teacherJwt = '';

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(MONGODB_URI);
    }
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db!.dropDatabase();
    const inst = await Institution.create({
      name: 'Year Cal College',
      code: 'YCC1',
      slug: `ycc1-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
    });
    const dept = await Department.create({
      institutionId: inst._id,
      code: 'CSE',
      name: 'CSE',
    });
    const edu = await Educator.create({
      institutionId: inst._id,
      departmentId: dept._id,
      employeeCode: 'FAC-12',
      name: 'Prof. Year Cal',
      email: 'year@ycc.edu',
    });
    const user = await User.create({
      institutionId: inst._id,
      departmentId: dept._id,
      educatorId: edu._id,
      name: 'Prof. Year Cal',
      email: 'year@ycc.edu',
      passwordHash: 'unused',
      role: 'TEACHER',
      status: 'ACTIVE',
      emailVerified: true,
      tokenVersion: 0,
    });
    const ay = await AcademicYear.create({
      institutionId: inst._id,
      name: '2026-2027',
      startDateKey: '2026-07-01',
      endDateKey: '2027-06-30',
      minTeachingDays: 180,
      status: 'ACTIVE',
    });
    await Term.create({
      institutionId: inst._id,
      academicYearId: ay._id,
      name: 'Odd Semester',
      code: 'ODD',
      startDateKey: '2026-07-01',
      endDateKey: '2026-12-15',
      status: 'ACTIVE',
    });

    teacherJwt = signAccessToken(
      {
        userId: user._id.toString(),
        institutionId: inst._id.toString(),
        role: 'TEACHER',
        departmentId: dept._id.toString(),
        educatorId: edu._id.toString(),
        tokenVersion: 0,
      },
      config.JWT_ACCESS_SECRET
    );
  });

  it('returns all 12 months (365 days) from GET /api/v1/teacher/me/calendar even when an ACTIVE 6-month Term exists', async () => {
    const res = await request(app)
      .get('/api/v1/teacher/me/calendar')
      .set('Authorization', `Bearer ${teacherJwt}`);
    expect(res.status).toBe(200);
    const days: any[] = res.body?.data?.days || [];
    expect(days.length).toBe(365);
    const months = new Set(days.map((d) => String(d.dateKey).slice(0, 7)));
    expect(months.size).toBe(12);
  });
});
