import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig, SolveResult } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  Institution,
  User,
  Department,
  Program,
  Cohort,
  StudentGroup,
  VenueType,
  Venue,
  Educator,
  Course,
  CourseOffering,
  Timetable,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';
import { buildSolveRequest } from '../src/solver/solveRequestBuilder.js';

describe('Timetable Solver Integration & Engine Tests (/api/timetables/*)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5005,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_solver',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-solver-access-secret-at-least-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-solver-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institutionA: any;
  let institutionB: any;
  let adminA: any;
  let adminAUnverified: any;
  let coordinatorA: any;
  let adminB: any;

  let tokenAdminA: string;
  let tokenAdminAUnverified: string;
  let tokenCoordinatorA: string;
  let tokenAdminB: string;

  let deptA: any;
  let progA: any;
  let cohortA: any;
  let groupA: any;
  let vTypeLecture: any;
  let vTypeLab: any;
  let venueLH: any;
  let venueLab: any;
  let eduA: any;
  let eduB: any;
  let courseAlgo: any;
  let courseLab: any;
  let offAlgo: any;
  let offLab: any;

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
    vi.restoreAllMocks();

    // Tenant A
    institutionA = await Institution.create({
      name: 'Apex Institute of Technology',
      code: 'AIT',
      slug: 'ait',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
      academicYear: '2026-2027',
      term: 'ODD',
    });

    // Tenant B
    institutionB = await Institution.create({
      name: 'Beta University of Engineering',
      code: 'BUE',
      slug: 'bue',
      timeConfig: {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '08:30',
        slotMinutes: 50,
        slotsPerDay: 8,
        breaks: [{ afterSlot: 4, minutes: 50, label: 'Lunch' }],
      },
      academicYear: '2026-2027',
      term: 'ODD',
    });

    // Users Tenant A
    adminA = await User.create({
      institutionId: institutionA._id,
      email: 'admin.verified@ait.edu',
      passwordHash: 'argon2id_hash_placeholder',
      name: 'Dr. Admin Verified',
      role: 'ADMIN',
      emailVerified: true,
    });

    adminAUnverified = await User.create({
      institutionId: institutionA._id,
      email: 'admin.unverified@ait.edu',
      passwordHash: 'argon2id_hash_placeholder',
      name: 'Dr. Admin Unverified',
      role: 'ADMIN',
      emailVerified: false,
    });

    coordinatorA = await User.create({
      institutionId: institutionA._id,
      email: 'coordinator@ait.edu',
      passwordHash: 'argon2id_hash_placeholder',
      name: 'Prof. Coordinator',
      role: 'COORDINATOR',
      emailVerified: true,
    });

    // User Tenant B
    adminB = await User.create({
      institutionId: institutionB._id,
      email: 'admin@bue.edu',
      passwordHash: 'argon2id_hash_placeholder',
      name: 'Dean Beta',
      role: 'ADMIN',
      emailVerified: true,
    });

    tokenAdminA = signAccessToken(
      {
        userId: adminA._id.toString(),
        institutionId: institutionA._id.toString(),
        role: 'ADMIN',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    tokenAdminAUnverified = signAccessToken(
      {
        userId: adminAUnverified._id.toString(),
        institutionId: institutionA._id.toString(),
        role: 'ADMIN',
        emailVerified: false,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    tokenCoordinatorA = signAccessToken(
      {
        userId: coordinatorA._id.toString(),
        institutionId: institutionA._id.toString(),
        role: 'COORDINATOR',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    tokenAdminB = signAccessToken(
      {
        userId: adminB._id.toString(),
        institutionId: institutionB._id.toString(),
        role: 'ADMIN',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // Populate Academic Data in Tenant A
    deptA = await Department.create({
      institutionId: institutionA._id,
      name: 'Computer Science',
      code: 'CSE',
      hodName: 'Dr. Turing',
    });

    progA = await Program.create({
      institutionId: institutionA._id,
      departmentId: deptA._id,
      name: 'B.Tech CSE',
      code: 'BT-CSE',
      durationYears: 4,
    });

    cohortA = await Cohort.create({
      institutionId: institutionA._id,
      departmentId: deptA._id,
      programId: progA._id,
      code: 'CSE-3A',
      name: 'CSE 3rd Year Sec A',
      academicYear: 3,
      semester: 5,
      section: 'A',
      headcount: 60,
    });

    groupA = await StudentGroup.create({
      institutionId: institutionA._id,
      cohortId: cohortA._id,
      code: 'CSE-3A-G1',
      name: 'Batch G1',
      headcount: 30,
    });

    vTypeLecture = await VenueType.create({
      institutionId: institutionA._id,
      code: 'LEC-HALL',
      name: 'Lecture Hall',
      isSpecialized: false,
    });

    vTypeLab = await VenueType.create({
      institutionId: institutionA._id,
      code: 'COMP-LAB',
      name: 'Computer Lab',
      isSpecialized: true,
    });

    venueLH = await Venue.create({
      institutionId: institutionA._id,
      code: 'LH-101',
      name: 'Lecture Hall 101',
      building: 'Academic Block A',
      floor: 1,
      venueTypeId: vTypeLecture._id,
      capacity: 70,
    });

    venueLab = await Venue.create({
      institutionId: institutionA._id,
      code: 'LAB-101',
      name: 'Lab 101',
      building: 'Science Block B',
      floor: 2,
      venueTypeId: vTypeLab._id,
      capacity: 40,
    });

    eduA = await Educator.create({
      institutionId: institutionA._id,
      employeeCode: 'EMP101',
      name: 'Dr. Vikram Kapoor',
      email: 'v.kapoor@ait.edu',
      departmentId: deptA._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 18,
    });

    eduB = await Educator.create({
      institutionId: institutionA._id,
      employeeCode: 'EMP102',
      name: 'Prof. Neha Sharma',
      email: 'n.sharma@ait.edu',
      departmentId: deptA._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 18,
    });

    courseAlgo = await Course.create({
      institutionId: institutionA._id,
      departmentId: deptA._id,
      code: 'CS301',
      name: 'Design & Analysis of Algorithms',
      type: 'THEORY',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vTypeLecture._id,
    });

    courseLab = await Course.create({
      institutionId: institutionA._id,
      departmentId: deptA._id,
      code: 'CS391',
      name: 'Systems Programming Lab',
      type: 'LAB',
      lectureHours: 0,
      tutorialHours: 0,
      practicalHours: 2,
      requiredVenueTypeId: vTypeLab._id,
    });

    offAlgo = await CourseOffering.create({
      institutionId: institutionA._id,
      courseId: courseAlgo._id,
      cohortId: cohortA._id,
      educatorId: eduA._id,
      sessionsPerWeek: 3,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vTypeLecture._id,
    });

    offLab = await CourseOffering.create({
      institutionId: institutionA._id,
      courseId: courseLab._id,
      cohortId: cohortA._id,
      studentGroupId: groupA._id,
      educatorId: eduB._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vTypeLab._id,
    });
  });

  // -------------------------------------------------------------------------
  // 1. SolveRequestBuilder Output Validation
  // -------------------------------------------------------------------------
  it('SolveRequestBuilder compiles tenant entities into a schema-valid SolveRequestPayload', async () => {
    const payload = await buildSolveRequest(institutionA._id.toString(), {
      academicYear: '2026-2027',
      term: 'ODD',
      timeLimitSeconds: 25,
    });

    expect(payload.institutionId).toBe(institutionA._id.toString());
    expect(payload.academicYear).toBe('2026-2027');
    expect(payload.term).toBe('ODD');
    expect(payload.timeConfig.days).toEqual([1, 2, 3, 4, 5]);
    expect(payload.timeConfig.slotsPerDay).toBe(7);
    expect(payload.cohorts.length).toBe(1);
    expect(payload.cohorts[0].code).toBe('CSE-3A');
    expect(payload.studentGroups.length).toBe(1);
    expect(payload.studentGroups[0].code).toBe('CSE-3A-G1');
    expect(payload.educators.length).toBe(2);
    expect(payload.venues.length).toBe(2);
    expect(payload.venues.every((v) => v.isSpare === false)).toBe(true);
    expect(payload.courses.length).toBe(2);
    expect(payload.offerings.length).toBe(2);
    expect(payload.offerings[0].courseCode).toBe('CS301');
    expect(payload.offerings[0].courseName).toBe('Design & Analysis of Algorithms');
    expect(payload.solveOptions.timeLimitSeconds).toBe(25);

    // Create a spare venue and verify SolveRequestBuilder propagates isSpare: true
    const spare = await Venue.create({
      institutionId: institutionA._id,
      code: 'LH-SPARE',
      name: 'Overflow Hall',
      building: 'Annex',
      floor: 1,
      venueTypeId: vTypeLecture._id,
      capacity: 80,
      isSpare: true,
    });
    const updatedPayload = await buildSolveRequest(institutionA._id.toString(), {
      academicYear: '2026-2027',
      term: 'ODD',
    });
    const mappedSpare = updatedPayload.venues.find((v) => v.id === spare._id.toString());
    expect(mappedSpare).toBeDefined();
    expect(mappedSpare?.isSpare).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 2. POST /api/timetables/solve (Feasible & Infeasible)
  // -------------------------------------------------------------------------
  it('POST /api/timetables/solve dispatches payload and saves draft Timetable on success', async () => {
    // Mock solver fetch response
    const mockSolveResult: SolveResult = {
      status: 'OPTIMAL',
      solveTimeMs: 145.2,
      objectiveValue: 42.0,
      gapPercent: 0.0,
      sessions: [
        {
          courseOfferingId: offAlgo._id.toString(),
          educatorId: eduA._id.toString(),
          venueId: venueLH._id.toString(),
          cohortId: cohortA._id.toString(),
          dayOfWeek: 1,
          startSlotIndex: 0,
          durationSlots: 1,
          sessionType: 'LECTURE',
        },
        {
          courseOfferingId: offAlgo._id.toString(),
          educatorId: eduA._id.toString(),
          venueId: venueLH._id.toString(),
          cohortId: cohortA._id.toString(),
          dayOfWeek: 2,
          startSlotIndex: 0,
          durationSlots: 1,
          sessionType: 'LECTURE',
        },
        {
          courseOfferingId: offAlgo._id.toString(),
          educatorId: eduA._id.toString(),
          venueId: venueLH._id.toString(),
          cohortId: cohortA._id.toString(),
          dayOfWeek: 3,
          startSlotIndex: 0,
          durationSlots: 1,
          sessionType: 'LECTURE',
        },
        {
          courseOfferingId: offLab._id.toString(),
          educatorId: eduB._id.toString(),
          venueId: venueLab._id.toString(),
          cohortId: cohortA._id.toString(),
          studentGroupId: groupA._id.toString(),
          dayOfWeek: 4,
          startSlotIndex: 1,
          durationSlots: 2,
          sessionType: 'PRACTICAL',
        },
      ],
      musCoreRuleIds: [],
    };

    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => mockSolveResult,
    } as any);

    const res = await request(app)
      .post('/api/timetables/solve')
      .set('Cookie', [`accessToken=${tokenAdminA}`])
      .send({
        academicYear: '2026-2027',
        term: 'ODD',
        timeLimitSeconds: 30,
      });

    expect(fetchSpy).toHaveBeenCalled();
    expect(res.status).toBe(201);
    expect(res.body.message).toContain('Timetable solved');
    expect(res.body.timetable).toBeDefined();
    expect(res.body.timetable.status).toBe('DRAFT');
    expect(res.body.timetable.version).toBe(1);
    expect(res.body.timetable.sessions.length).toBe(4);

    // Verify persisted in MongoDB
    const saved = await Timetable.findById(res.body.timetable._id, null, { skipTenantScoping: true });
    expect(saved).not.toBeNull();
    expect(saved?.status).toBe('DRAFT');
    expect(saved?.metrics.solverStatus).toBe('OPTIMAL');
  });

  it('POST /api/timetables/solve returns RFC 7807 422 with musExplanation when solver detects infeasibility', async () => {
    const mockInfeasibleResult = {
      status: 'INFEASIBLE',
      solveTimeMs: 48.6,
      objectiveValue: 0.0,
      gapPercent: 0.0,
      sessions: [],
      musExplanation:
        'Conflict detected between Educator Workload Cap and Course Allocation: Dr. Vikram Kapoor has maxHoursPerWeek=4, but assigned offerings require 8 hours.',
      conflictingRuleIds: ['educator-weekly-cap-EMP101', 'offering-alloc-offAlgo'],
    };

    vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => mockInfeasibleResult,
    } as any);

    const res = await request(app)
      .post('/api/timetables/solve')
      .set('Cookie', [`accessToken=${tokenCoordinatorA}`])
      .send({
        academicYear: '2026-2027',
        term: 'ODD',
      });

    expect(res.status).toBe(422);
    expect(res.body.type).toBe('https://chronosai.internal/errors/solver-infeasible');
    expect(res.body.title).toBe('Timetable Solver Infeasible');
    expect(res.body.detail).toContain('Conflict detected between Educator Workload Cap');
    expect(res.body.musExplanation).toBeDefined();
    expect(res.body.conflictingRuleIds).toEqual([
      'educator-weekly-cap-EMP101',
      'offering-alloc-offAlgo',
    ]);

    // Zero timetables should have been persisted
    const count = await Timetable.countDocuments({}, { skipTenantScoping: true });
    expect(count).toBe(0);
  });

  it('POST /api/timetables/solve returns RFC 7807 504 when solver microservice times out', async () => {
    vi.spyOn(global, 'fetch').mockImplementationOnce(async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'AbortError';
      throw err;
    });

    const res = await request(app)
      .post('/api/timetables/solve')
      .set('Cookie', [`accessToken=${tokenAdminA}`])
      .send({
        academicYear: '2026-2027',
        term: 'ODD',
        timeLimitSeconds: 1,
      });

    expect(res.status).toBe(504);
    expect(res.body.type).toBe('https://chronosai.internal/errors/solver-timeout');
    expect(res.body.title).toBe('Solver Gateway Timeout');
    expect(res.body.detail).toContain('timeout threshold');
  });

  // -------------------------------------------------------------------------
  // 3. GET /api/timetables and GET /api/timetables/:id
  // -------------------------------------------------------------------------
  it('GET /api/timetables lists timetables for active tenant with filtering', async () => {
    await Timetable.create([
      {
        institutionId: institutionA._id,
        academicYear: '2026-2027',
        term: 'ODD',
        status: 'DRAFT',
        version: 1,
        sessions: [],
        metrics: { solverStatus: 'FEASIBLE', solveTimeMs: 120 },
      },
      {
        institutionId: institutionA._id,
        academicYear: '2026-2027',
        term: 'EVEN',
        status: 'PUBLISHED',
        version: 2,
        sessions: [],
        metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 150 },
      },
    ]);

    // Unfiltered
    const res = await request(app)
      .get('/api/timetables')
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(res.status).toBe(200);
    expect(res.body.length).toBe(2);

    // Filtered by term=EVEN
    const resFiltered = await request(app)
      .get('/api/timetables?term=EVEN')
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(resFiltered.status).toBe(200);
    expect(resFiltered.body.length).toBe(1);
    expect(resFiltered.body[0].term).toBe('EVEN');
  });

  it('GET /api/timetables/:id populates course, educator, and venue metadata', async () => {
    const timetable = await Timetable.create({
      institutionId: institutionA._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 1,
      sessions: [
        {
          courseOfferingId: offAlgo._id,
          courseId: courseAlgo._id,
          cohortId: cohortA._id,
          educatorId: eduA._id,
          venueId: venueLH._id,
          day: 1,
          slot: 0,
          duration: 1,
          dayOfWeek: 1,
          startSlotIndex: 0,
          durationSlots: 1,
          sessionType: 'LECTURE',
        },
      ],
      metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 80 },
    });

    const res = await request(app)
      .get(`/api/timetables/${timetable._id}`)
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(res.status).toBe(200);
    expect(res.body._id).toBe(timetable._id.toString());
    expect(res.body.sessions[0].courseCode).toBe('CS301');
    expect(res.body.sessions[0].courseName).toBe('Design & Analysis of Algorithms');
    expect(res.body.sessions[0].educatorName).toBe('Dr. Vikram Kapoor');
    expect(res.body.sessions[0].venueCode).toBe('LH-101');
    expect(res.body.sessions[0].cohortCode).toBe('CSE-3A');
  });

  // -------------------------------------------------------------------------
  // 4. Email Verification Requirement for Publishing
  // -------------------------------------------------------------------------
  it('PATCH /api/timetables/:id/publish blocks unverified administrator with 403 Forbidden', async () => {
    const timetable = await Timetable.create({
      institutionId: institutionA._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 1,
      sessions: [],
      metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 100 },
    });

    const res = await request(app)
      .patch(`/api/timetables/${timetable._id}/publish`)
      .set('Cookie', [`accessToken=${tokenAdminAUnverified}`]);

    expect(res.status).toBe(403);
    expect(res.body.title).toBe('Email Verification Required');
    expect(res.body.detail).toContain('requires a verified administrator email');

    // Document should still be DRAFT
    const check = await Timetable.findById(timetable._id, null, { skipTenantScoping: true });
    expect(check?.status).toBe('DRAFT');
  });

  it('PATCH /api/timetables/:id/publish promotes draft to PUBLISHED when email is verified', async () => {
    const timetable = await Timetable.create({
      institutionId: institutionA._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 1,
      sessions: [],
      metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 100 },
    });

    const res = await request(app)
      .patch(`/api/timetables/${timetable._id}/publish`)
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Timetable successfully published');
    expect(res.body.timetable.status).toBe('PUBLISHED');
    expect(res.body.timetable.publishedAt).toBeDefined();

    const updated = await Timetable.findById(timetable._id, null, { skipTenantScoping: true });
    expect(updated?.status).toBe('PUBLISHED');
    expect(updated?.publishedBy?.toString()).toBe(adminA._id.toString());
  });

  it('PATCH /api/timetables/:id/publish transitions previously published timetables for same academic year & term to ARCHIVED', async () => {
    // Timetable 1 already published
    const oldPublished = await Timetable.create({
      institutionId: institutionA._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 1,
      sessions: [],
      metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 100 },
    });

    // Timetable 2 is draft for same academic year & term
    const newDraft = await Timetable.create({
      institutionId: institutionA._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 2,
      sessions: [],
      metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 110 },
    });

    const res = await request(app)
      .patch(`/api/timetables/${newDraft._id}/publish`)
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(res.status).toBe(200);
    expect(res.body.timetable.status).toBe('PUBLISHED');

    const oldCheck = await Timetable.findById(oldPublished._id, null, { skipTenantScoping: true });
    expect(oldCheck?.status).toBe('ARCHIVED');

    const newCheck = await Timetable.findById(newDraft._id, null, { skipTenantScoping: true });
    expect(newCheck?.status).toBe('PUBLISHED');
  });

  // -------------------------------------------------------------------------
  // 5. Cross-Tenant Isolation
  // -------------------------------------------------------------------------
  it('Cross-tenant isolation: Tenant A cannot view or publish Tenant B timetables', async () => {
    // Timetable created in Tenant B
    const timetableB = await Timetable.create({
      institutionId: institutionB._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 1,
      sessions: [],
      metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 95 },
    });

    // Tenant B can access their own timetable
    const resGetB = await request(app)
      .get(`/api/timetables/${timetableB._id}`)
      .set('Cookie', [`accessToken=${tokenAdminB}`]);

    expect(resGetB.status).toBe(200);
    expect(resGetB.body._id).toBe(timetableB._id.toString());

    // Tenant A attempts to view Tenant B's timetable
    const resGet = await request(app)
      .get(`/api/timetables/${timetableB._id}`)
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(resGet.status).toBe(404);
    expect(resGet.body.title).toBe('Timetable Not Found');

    // Tenant A attempts to publish Tenant B's timetable
    const resPublish = await request(app)
      .patch(`/api/timetables/${timetableB._id}/publish`)
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(resPublish.status).toBe(404);

    // Tenant A lists timetables -> Tenant B's timetable must not appear
    const resList = await request(app)
      .get('/api/timetables')
      .set('Cookie', [`accessToken=${tokenAdminA}`]);

    expect(resList.status).toBe(200);
    const ids = resList.body.map((t: any) => t._id);
    expect(ids).not.toContain(timetableB._id.toString());
  });
});

async function clearDatabase() {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}
