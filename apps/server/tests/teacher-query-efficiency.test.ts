import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose, { Types } from 'mongoose';
import jwt from 'jsonwebtoken';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  AcademicYear,
  Cohort,
  Course,
  Department,
  Educator,
  Institution,
  LeavePolicyConfig,
  Program,
  Term,
  Timetable,
  TimetableSlot,
  User,
  Venue,
  VenueType,
  syncTimetableSlots,
} from '../src/models/index.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';
import { ensureDefaultLeavePolicies } from '../src/services/leavePolicyService.js';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_be13';

const config: EnvConfig = {
  NODE_ENV: 'test',
  PORT: 0,
  MONGODB_URI,
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'be13-test-access-secret-minimum-32-chars',
  JWT_REFRESH_SECRET: 'be13-test-refresh-secret-minimum-32-chars',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
  IMPORT_RETENTION_DAYS: 90,
  LEAVE_STORAGE_PROVIDER: 'local',
  LEAVE_STORAGE_DIR: './tmp_be13_leave',
  ENABLE_DNS_MX_CHECK: false,
  TRUST_PROXY: false,
  EXPOSE_DEBUG_TOKENS: 'true',
};

describe('BE-13: TimetableSlot Non-Partial Index & Teacher Endpoint Query Deduplication', () => {
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(MONGODB_URI);
    }
    app = createApp(config);
    await TimetableSlot.syncIndexes();
  });

  afterAll(async () => {
    mongoose.set('debug', false);
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db!.dropDatabase();
    await TimetableSlot.syncIndexes();
  });

  it('uses non-partial educator index on TimetableSlot without scanning the whole timetable', async () => {
    const inst = await Institution.create({
      name: 'Index Verification College',
      code: 'IVC1',
      slug: `ivc1-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
    });

    await TenantContext.run(inst._id.toString(), async () => {
      const dept = await Department.create({
        institutionId: inst._id,
        code: 'CSE',
        name: 'Computer Science',
      });
      const program = await Program.create({
        institutionId: inst._id,
        departmentId: dept._id,
        code: 'BTECH-CSE',
        name: 'B.Tech CSE',
        durationYears: 4,
      });
      const course = await Course.create({
        institutionId: inst._id,
        departmentId: dept._id,
        code: 'CS101',
        name: 'Algorithms',
        type: 'THEORY',
        hoursPerWeek: 3,
      });
      // 30 distinct non-overlapping slots (3 per educator across 10 educators)
      const cohorts = await Cohort.insertMany(
        Array.from({ length: 10 }, (_, idx) => ({
          institutionId: inst._id,
          departmentId: dept._id,
          programId: program._id,
          code: `CSE-1${idx}`,
          name: `CSE 1-${idx}`,
          section: String.fromCharCode(65 + idx),
          academicYear: 1,
          headcount: 60,
          semester: 1,
        }))
      );
      const educators = await Educator.insertMany(
        Array.from({ length: 10 }, (_, idx) => ({
          institutionId: inst._id,
          departmentId: dept._id,
          employeeCode: `E-10${idx}`,
          name: `Prof. Index ${idx}`,
          email: `idx${idx}@ivc.edu`,
        }))
      );
      const vType = await VenueType.create({
        institutionId: inst._id,
        code: 'LH',
        name: 'Lecture Hall',
        isSpecialized: false,
      });
      const venues = await Venue.insertMany(
        Array.from({ length: 10 }, (_, idx) => ({
          institutionId: inst._id,
          venueTypeId: vType._id,
          building: 'Main',
          code: `R-10${idx}`,
          name: `Room 10${idx}`,
          capacity: 70,
        }))
      );

      const sessions = educators.flatMap((ed, edIdx) =>
        [1, 2, 3].map((dayOffset) => ({
          _id: new Types.ObjectId(),
          courseId: course._id,
          cohortId: cohorts[edIdx]._id,
          educatorId: ed._id,
          venueId: venues[edIdx]._id,
          day: dayOffset,
          slot: edIdx % 5,
          duration: 1,
          sessionType: 'LECTURE' as const,
          isOverridden: edIdx === 0 && dayOffset === 3,
        }))
      );

      const tt = await Timetable.create({
        institutionId: inst._id,
        academicYear: '2026-2027',
        term: 'ODD',
        version: 1,
        status: 'PUBLISHED',
        sessions,
      });

      await syncTimetableSlots(tt);

      const targetEducatorId = educators[0]._id;
      const explained: any = await TimetableSlot.find({
        institutionId: inst._id,
        timetableId: tt._id,
        educatorId: targetEducatorId,
      }).explain('executionStats');

      const stats = explained.executionStats;
      expect(stats.nReturned).toBe(3);
      expect(stats.totalDocsExamined).toBeLessThanOrEqual(3);
      expect(stats.totalKeysExamined).toBeLessThanOrEqual(4);
    });
  });

  it('executes <= 10 deduplicated Mongo queries on /teacher/me/bootstrap and /teacher/me/timetable on cold cache', async () => {
    const inst = await Institution.create({
      name: 'Query Efficiency Univ',
      code: 'QEU1',
      slug: `qeu1-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
      timezone: 'Asia/Kolkata',
    });

    let teacherJwt = '';
    await TenantContext.run(inst._id.toString(), async () => {
      const dept = await Department.create({
        institutionId: inst._id,
        code: 'ECE',
        name: 'Electronics',
      });
      const program = await Program.create({
        institutionId: inst._id,
        departmentId: dept._id,
        code: 'BTECH-ECE',
        name: 'B.Tech ECE',
        durationYears: 4,
      });
      const year = await AcademicYear.create({
        institutionId: inst._id,
        name: '2026-2027',
        startDateKey: '2026-07-01',
        endDateKey: '2027-06-30',
        startDate: new Date('2026-07-01T00:00:00Z'),
        endDate: new Date('2027-06-30T00:00:00Z'),
        status: 'ACTIVE',
      });
      const term = await Term.create({
        institutionId: inst._id,
        academicYearId: year._id,
        code: 'ODD-26',
        name: 'Odd Term',
        startDateKey: '2026-07-01',
        endDateKey: '2026-12-20',
        startDate: new Date('2026-07-01T00:00:00Z'),
        endDate: new Date('2026-12-20T00:00:00Z'),
        status: 'ACTIVE',
      });
      const course = await Course.create({
        institutionId: inst._id,
        departmentId: dept._id,
        code: 'EC201',
        name: 'Signals',
        type: 'THEORY',
        hoursPerWeek: 4,
      });
      const cohort = await Cohort.create({
        institutionId: inst._id,
        departmentId: dept._id,
        programId: program._id,
        code: 'ECE-2A',
        name: 'ECE 2A',
        section: 'A',
        academicYear: 1,
        headcount: 60,
        semester: 3,
      });
      const vType = await VenueType.create({
        institutionId: inst._id,
        code: 'LH',
        name: 'Lecture Hall',
        isSpecialized: false,
      });
      const venue = await Venue.create({
        institutionId: inst._id,
        venueTypeId: vType._id,
        building: 'Main',
        code: 'LH-202',
        name: 'Lecture Hall 202',
        capacity: 75,
      });
      const educator = await Educator.create({
        institutionId: inst._id,
        departmentId: dept._id,
        employeeCode: 'FAC-QEU-1',
        name: 'Dr. Query Slim',
        email: 'qeu.teacher@qeu.edu',
        employmentType: 'PERMANENT',
        leaveEligible: true,
      });
      const user = await User.create({
        institutionId: inst._id,
        name: 'Dr. Query Slim',
        email: 'qeu.teacher@qeu.edu',
        passwordHash: 'not-used-in-jwt-test',
        role: 'TEACHER',
        departmentId: dept._id,
        educatorId: educator._id,
        emailVerified: true,
        status: 'ACTIVE',
        tokenVersion: 0,
      });

      const tt = await Timetable.create({
        institutionId: inst._id,
        academicYear: '2026-2027',
        term: 'ODD',
        version: 1,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        sessions: [1, 2, 3, 4, 5].map((day) => ({
          _id: new Types.ObjectId(),
          courseId: course._id,
          cohortId: cohort._id,
          educatorId: educator._id,
          venueId: venue._id,
          day,
          slot: 0,
          duration: 1,
          sessionType: 'LECTURE',
        })),
      });
      await Term.findByIdAndUpdate(term._id, { activeTimetableId: tt._id });

      // Pre-seed default policies only (balances intentionally NOT pre-seeded to verify true cold-start bulk insert <= 10 queries)
      await LeavePolicyConfig.syncIndexes();
      await ensureDefaultLeavePolicies(inst._id.toString(), false);

      teacherJwt = jwt.sign(
        {
          userId: user._id.toString(),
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

    // Warm auth middleware session lookup once (or include it: still <= 10!)
    let activeCount = false;
    const queries: Array<{ col: string; op: string }> = [];
    mongoose.set('debug', (col: string, op: string) => {
      if (activeCount) queries.push({ col, op });
    });

    try {
      // 1. /teacher/me/bootstrap
      queries.length = 0;
      activeCount = true;
      const bootRes = await request(app)
        .get('/api/v1/teacher/me/bootstrap')
        .set('Authorization', `Bearer ${teacherJwt}`);
      activeCount = false;

      expect(bootRes.status).toBe(200);
      expect(bootRes.body.data.leaveBalances.length).toBeGreaterThanOrEqual(5);
      expect(bootRes.body.data.todayDigest).toBeDefined();
      const bootQueryCount = queries.length;
      expect(bootQueryCount).toBeLessThanOrEqual(10);

      // 2. /teacher/me/timetable (1 month range — cold projection cache key)
      queries.length = 0;
      activeCount = true;
      const ttRes = await request(app)
        .get('/api/v1/teacher/me/timetable?from=2026-08-01&to=2026-08-31')
        .set('Authorization', `Bearer ${teacherJwt}`);
      activeCount = false;

      expect(ttRes.status).toBe(200);
      expect(ttRes.body.data.weeklySessions).toHaveLength(5);
      expect(ttRes.body.data.projection.days.length).toBe(31);
      const ttQueryCount = queries.length;
      expect(ttQueryCount).toBeLessThanOrEqual(10);
    } finally {
      mongoose.set('debug', false);
    }
  });
});
