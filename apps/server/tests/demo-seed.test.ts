import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose, { Types } from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  Institution,
  User,
  RefreshToken,
  Department,
  Program,
  Cohort,
  StudentGroup,
  VenueType,
  Venue,
  Educator,
  Course,
  CourseOffering,
  DynamicHODRule,
  Timetable,
  AcademicYear,
  CalendarEvent,
  ImportSession,
  ImportIssue,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';
import { purgeExpiredDemoTenants } from '../src/controllers/demoController.js';

describe('Ephemeral Demo Sandbox Seeder & Lifecycle Suite (/api/demo/*)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5005,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_demo_seed',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-demo-secret-at-least-32-characters-long!',
    JWT_REFRESH_SECRET: 'test-demo-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  async function clearDatabase() {
    await Promise.all([
      Institution.deleteMany({}),
      User.deleteMany({}).setOptions({ skipTenantScoping: true }),
      RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Department.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Program.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Cohort.deleteMany({}).setOptions({ skipTenantScoping: true }),
      StudentGroup.deleteMany({}).setOptions({ skipTenantScoping: true }),
      VenueType.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Venue.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Educator.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Course.deleteMany({}).setOptions({ skipTenantScoping: true }),
      CourseOffering.deleteMany({}).setOptions({ skipTenantScoping: true }),
      DynamicHODRule.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Timetable.deleteMany({}).setOptions({ skipTenantScoping: true }),
      AcademicYear.deleteMany({}).setOptions({ skipTenantScoping: true }),
      CalendarEvent.deleteMany({}).setOptions({ skipTenantScoping: true }),
      ImportSession.deleteMany({}).setOptions({ skipTenantScoping: true }),
      ImportIssue.deleteMany({}).setOptions({ skipTenantScoping: true }),
    ]);
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await clearDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  it('POST /api/demo/seed creates isolated tenant with 4 cohorts, 7 educators, 6 venues, 37 published sessions', async () => {
    const res = await request(app).post('/api/demo/seed').send();

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.redirectUrl).toBe('/app');
    expect(res.body.institution).toBeDefined();
    expect(res.body.institution.name).toBe('Apex Institute of Technology (Demo Campus)');
    expect(res.body.institution.isDemo).toBe(true);
    expect(res.body.institution.code).toMatch(/^DEMO-AIT-[A-Z0-9]+$/);
    expect(res.body.institution.slug).toMatch(/^demo-ait-[a-z0-9]+$/);
    expect(res.body.user).toBeDefined();
    expect(res.body.user.role).toBe('ADMIN');
    expect(res.body.user.emailVerified).toBe(true);
    expect(res.body.user.email).toMatch(/^demo-admin-[a-z0-9]+@chronosai\.org$/);

    const demoInstId = new Types.ObjectId(res.body.institution.id);

    // Verify cookies set (accessToken, jwt, refreshToken)
    const setCookieHeaders = res.headers['set-cookie'] as unknown as string[];
    expect(setCookieHeaders).toBeDefined();
    const cookieString = setCookieHeaders.join(';');
    expect(cookieString).toContain('accessToken=');
    expect(cookieString).toContain('jwt=');
    expect(cookieString).toContain('refreshToken=');

    // Verify 4 Cohorts
    const cohorts = await Cohort.find({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true });
    expect(cohorts.length).toBe(4);
    const cohortCodes = cohorts.map((c) => c.code).sort();
    expect(cohortCodes).toEqual(['AIML-3A', 'CSE-3A', 'CSE-3B', 'ECE-2A']);

    // Verify 7 Educators
    const educators = await Educator.find({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true });
    expect(educators.length).toBe(7);
    const empCodes = educators.map((e) => e.employeeCode).sort();
    expect(empCodes).toEqual([
      'EMP-101',
      'EMP-102',
      'EMP-103',
      'EMP-104',
      'EMP-105',
      'EMP-106',
      'EMP-107',
    ]);

    // Verify 6 Venues
    const venues = await Venue.find({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true });
    expect(venues.length).toBe(6);
    const venueCodes = venues.map((v) => v.code).sort();
    expect(venueCodes).toEqual([
      'LAB-AI',
      'LAB-SFT',
      'LAB-SYS',
      'LH-101',
      'LH-102',
      'LH-201',
    ]);

    // Verify 11 Courses
    const courses = await Course.find({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true });
    expect(courses.length).toBe(11);
    const courseCodes = courses.map((c) => c.code).sort();
    expect(courseCodes).toEqual([
      'CS301',
      'CS302',
      'CS303',
      'CS304',
      'CS305',
      'CS391',
      'CS392',
      'CS393',
      'EC201',
      'EC202',
      'EC291',
    ]);

    // Verify Pre-seeded PUBLISHED Timetable with 37 sessions
    const timetable = await Timetable.findOne({
      institutionId: demoInstId,
      status: 'PUBLISHED',
    }).setOptions({ skipTenantScoping: true });
    expect(timetable).not.toBeNull();
    expect(timetable?.sessions.length).toBe(37);
    expect(timetable?.status).toBe('PUBLISHED');

    // Verify 21 Course Offerings seeded across all cohorts
    const offerings = await CourseOffering.find({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true });
    expect(offerings.length).toBe(21);

    // Verify all 37 sessions have courseOfferingId linked
    expect(timetable?.sessions.every((s) => s.courseOfferingId)).toBe(true);
  });

  it('Test session cookies are issued and /api/auth/me verifies demo session', async () => {
    const seedRes = await request(app).post('/api/demo/seed').send();
    expect(seedRes.status).toBe(201);

    const cookies = seedRes.headers['set-cookie'];

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', cookies);

    expect(meRes.status).toBe(200);
    expect(meRes.body.user).toBeDefined();
    expect(meRes.body.user.role).toBe('ADMIN');
    expect(meRes.body.user.emailVerified).toBe(true);
    expect(meRes.body.institution).toBeDefined();
    expect(meRes.body.institution.name).toBe('Apex Institute of Technology (Demo Campus)');
    expect(meRes.body.institution.isDemo).toBe(true);
  });

  it('DELETE /api/demo/purge cleanly deletes all demo tenant records and purges cookies', async () => {
    const seedRes = await request(app).post('/api/demo/seed').send();
    expect(seedRes.status).toBe(201);

    const cookies = seedRes.headers['set-cookie'];
    const demoInstId = new Types.ObjectId(seedRes.body.institution.id);

    // Verify records exist before purge
    expect(await Cohort.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(4);
    expect(await Educator.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(7);
    expect(await Venue.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(6);
    expect(await Timetable.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(1);

    // Call DELETE /api/demo/purge
    const purgeRes = await request(app)
      .delete('/api/demo/purge')
      .set('Cookie', cookies);

    expect(purgeRes.status).toBe(200);
    expect(purgeRes.body.success).toBe(true);

    // Verify cleared cookies in response
    const clearCookies = purgeRes.headers['set-cookie'] as unknown as string[];
    expect(clearCookies).toBeDefined();
    const clearCookieStr = clearCookies.join(';');
    expect(clearCookieStr).toContain('accessToken=;');
    expect(clearCookieStr).toContain('refreshToken=;');

    // Verify all records for demo tenant were dropped
    expect(await Institution.findById(demoInstId)).toBeNull();
    expect(await User.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await RefreshToken.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Cohort.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Educator.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Venue.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Course.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await CourseOffering.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await DynamicHODRule.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Timetable.countDocuments({ institutionId: demoInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
  });

  it('ensures cross-tenant isolation between demo tenant and real tenant', async () => {
    // 1. Create a real production institution (Tenant Real)
    const realInst = await Institution.create({
      name: 'Real University of Technology',
      code: 'RUT',
      slug: 'rut',
      isDemo: false,
    });
    const realUser = await User.create({
      institutionId: realInst._id,
      name: 'Real Admin',
      email: 'admin@rut.edu',
      passwordHash: 'dummy-hash',
      role: 'ADMIN',
      emailVerified: true,
    });
    const realDept = await Department.create({
      institutionId: realInst._id,
      name: 'Department of Physics',
      code: 'PHY',
    });
    const realCohort = await Cohort.create({
      institutionId: realInst._id,
      departmentId: realDept._id,
      programId: new Types.ObjectId(),
      code: 'PHY-1A',
      name: 'B.Sc Physics Year 1',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 45,
    });

    const realToken = signAccessToken(
      {
        userId: realUser._id.toString(),
        institutionId: realInst._id.toString(),
        role: 'ADMIN',
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // 2. Seed an ephemeral demo tenant
    const seedRes = await request(app).post('/api/demo/seed').send();
    expect(seedRes.status).toBe(201);
    const demoCookies = seedRes.headers['set-cookie'];

    // 3. Verify Real Tenant cannot see demo cohorts via /api/cohorts
    const realCohortRes = await request(app)
      .get('/api/cohorts')
      .set('Authorization', `Bearer ${realToken}`);
    expect(realCohortRes.status).toBe(200);
    expect(realCohortRes.body.length).toBe(1);
    expect(realCohortRes.body[0].code).toBe('PHY-1A');

    // 4. Verify Demo Tenant session cannot see Real Tenant's cohort
    const demoCohortRes = await request(app)
      .get('/api/cohorts')
      .set('Cookie', demoCookies);
    expect(demoCohortRes.status).toBe(200);
    expect(demoCohortRes.body.length).toBe(4);
    const demoCodes = demoCohortRes.body.map((c: any) => c.code);
    expect(demoCodes).not.toContain('PHY-1A');

    // 5. Purge demo tenant and verify Real Tenant's records remain 100% intact
    const purgeRes = await request(app)
      .delete('/api/demo/purge')
      .set('Cookie', demoCookies);
    expect(purgeRes.status).toBe(200);

    expect(await Institution.findById(realInst._id)).not.toBeNull();
    expect(await Cohort.findById(realCohort._id).setOptions({ skipTenantScoping: true })).not.toBeNull();
    expect(await Department.findById(realDept._id).setOptions({ skipTenantScoping: true })).not.toBeNull();
    expect(await User.findById(realUser._id).setOptions({ skipTenantScoping: true })).not.toBeNull();
  });

  it('cascading TTL expiration cleanup purges expired demo tenants', async () => {
    // Create an expired demo institution
    const expiredDemo = await Institution.create({
      name: 'Expired Demo Campus',
      code: 'DEMO-OLD-9999',
      slug: 'demo-old-9999',
      isDemo: true,
      expiresAt: new Date(Date.now() - 5000), // expired 5 seconds ago
    });
    await Cohort.create({
      institutionId: expiredDemo._id,
      departmentId: new Types.ObjectId(),
      programId: new Types.ObjectId(),
      code: 'OLD-1A',
      name: 'Old Cohort',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 30,
    });

    const activeDemo = await Institution.create({
      name: 'Active Demo Campus',
      code: 'DEMO-ACTIVE-1111',
      slug: 'demo-active-1111',
      isDemo: true,
      expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000), // expires in 2 hours
    });

    const purgedCount = await purgeExpiredDemoTenants();
    expect(purgedCount).toBe(1);

    expect(await Institution.findById(expiredDemo._id)).toBeNull();
    expect(await Cohort.countDocuments({ institutionId: expiredDemo._id }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Institution.findById(activeDemo._id)).not.toBeNull();
  });

  it('cascading TTL expiration cleanup purges orphaned demo tenant records whose Institution was dropped by MongoDB TTL index', async () => {
    // Simulate MongoDB TTL index having already dropped the Institution document,
    // leaving orphaned User, Cohort, Venue, and Timetable documents in the database.
    const orphanedInstId = new Types.ObjectId();

    await User.create({
      institutionId: orphanedInstId,
      email: 'demo-admin-orphaned99@chronosai.org',
      passwordHash: 'dummy',
      name: 'Orphaned Demo Admin',
      role: 'ADMIN',
      emailVerified: true,
    });

    await Cohort.create({
      institutionId: orphanedInstId,
      departmentId: new Types.ObjectId(),
      programId: new Types.ObjectId(),
      code: 'ORPHAN-1A',
      name: 'Orphaned Section',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 20,
    });

    await Venue.create({
      institutionId: orphanedInstId,
      name: 'Orphaned Room',
      code: 'ORPHAN-LH',
      building: 'Academic Block A',
      capacity: 50,
      venueTypeId: new Types.ObjectId(),
    });

    const demoYear = await AcademicYear.create({
      institutionId: orphanedInstId,
      name: '2026-2027',
      startDate: new Date('2026-07-01T00:00:00Z'),
      endDate: new Date('2027-06-30T00:00:00Z'),
      startDateKey: '2026-07-01',
      endDateKey: '2027-06-30',
      status: 'ACTIVE',
    });
    await CalendarEvent.create({
      institutionId: orphanedInstId,
      academicYearId: demoYear._id,
      title: 'Demo Holiday',
      type: 'HOLIDAY',
      startDate: new Date('2026-08-15T00:00:00Z'),
      endDate: new Date('2026-08-15T00:00:00Z'),
      startDateKey: '2026-08-15',
      endDateKey: '2026-08-15',
      createdBy: new Types.ObjectId(),
    });
    const demoImport = await ImportSession.create({
      institutionId: orphanedInstId,
      uploadedBy: new Types.ObjectId(),
      originalFilename: 'demo.csv',
      mimeType: 'text/csv',
      fileSizeBytes: 120,
      fileSha256: 'demo123',
      retentionExpiresAt: new Date(Date.now() + 86400_000),
    });
    await ImportIssue.create({
      institutionId: orphanedInstId,
      importSessionId: demoImport._id,
      severity: 'WARNING',
      category: 'DATA_QUALITY',
      code: 'DEMO_ISSUE',
      message: 'Demo warning',
    });

    // Ensure the Institution document definitely does NOT exist
    expect(await Institution.findById(orphanedInstId)).toBeNull();
    expect(await User.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(1);
    expect(await Cohort.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(1);
    expect(await Venue.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(1);
    expect(await AcademicYear.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(1);
    expect(await CalendarEvent.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(1);
    expect(await ImportSession.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(1);
    expect(await ImportIssue.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(1);

    // Run purgeExpiredDemoTenants
    const purgedCount = await purgeExpiredDemoTenants();
    expect(purgedCount).toBe(1);

    // Verify all orphaned child collections were completely cleaned up
    expect(await User.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Cohort.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await Venue.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await AcademicYear.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await CalendarEvent.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await ImportSession.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
    expect(await ImportIssue.countDocuments({ institutionId: orphanedInstId }).setOptions({ skipTenantScoping: true })).toBe(0);
  });
});

