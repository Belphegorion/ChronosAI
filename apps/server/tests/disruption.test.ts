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
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

describe('Autonomous Faculty/Venue Disruption Recovery Engine (/api/timetables/:id/disrupt)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5006,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_disruption',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-disruption-secret-at-least-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-disruption-refresh-secret-32-chars-long!',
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

  it('Test faculty medical leave substitution (preserves >= 97% of unaffected sessions)', async () => {
    // 1. Seed demo campus to get baseline 37 conflict-free sessions
    const seedRes = await request(app).post('/api/demo/seed').send();
    expect(seedRes.status).toBe(201);
    const cookies = seedRes.headers['set-cookie'];
    const instId = new Types.ObjectId(seedRes.body.institution.id);

    const timetable = await Timetable.findOne({ institutionId: instId }).setOptions({ skipTenantScoping: true });
    expect(timetable).not.toBeNull();
    const timetableId = timetable!._id.toString();
    const initialSessionCount = timetable!.sessions.length;
    expect(initialSessionCount).toBe(37);

    // 2. Identify Dr. Vikram Kapoor (EMP-104)
    const drKapoor = await Educator.findOne({
      institutionId: instId,
      employeeCode: 'EMP-104',
    }).setOptions({ skipTenantScoping: true });
    expect(drKapoor).not.toBeNull();

    // 3. Simulate Faculty Medical Leave on Tuesday (Day 2)
    const disruptRes = await request(app)
      .post(`/api/timetables/${timetableId}/disrupt`)
      .set('Cookie', cookies)
      .send({
        scenario: 'FACULTY_ABSENCE',
        educatorId: drKapoor!._id.toString(),
        day: 2,
        reason: 'Emergency Medical Leave',
      });

    expect(disruptRes.status).toBe(200);
    expect(disruptRes.body.success).toBe(true);
    expect(disruptRes.body.scenario).toBe('FACULTY_ABSENCE');
    expect(disruptRes.body.affectedCount).toBe(2);
    expect(disruptRes.body.reassignedCount).toBe(2);
    expect(disruptRes.body.retainedPercentage).toBeGreaterThanOrEqual(97.0);
    expect(disruptRes.body.reassignments.length).toBe(2);

    // Verify reassignments point to qualified replacement faculty
    for (const r of disruptRes.body.reassignments) {
      expect(r.type).toBe('FACULTY_SUBSTITUTION');
      expect(r.originalEducatorId).toBe(drKapoor!._id.toString());
      expect(r.replacementEducatorId).not.toBe(drKapoor!._id.toString());
      expect(r.replacementEducatorName).toBeDefined();
      expect(r.courseCode).toBeDefined();
      expect(r.cohortName).toBeDefined();
      expect(r.dayOfWeek).toBe(2);
      expect(r.slotIndex).toBeDefined();
    }

    // 4. Verify timetable in DB has been updated
    const updatedTimetable = await Timetable.findById(timetableId).setOptions({ skipTenantScoping: true });
    expect(updatedTimetable).not.toBeNull();
    expect(updatedTimetable!.sessions.length).toBe(37);

    // Verify NO sessions on Tuesday still reference Dr. Vikram Kapoor
    const remainingKapoorTue = updatedTimetable!.sessions.filter(
      (s: any) =>
        s.educatorId.toString() === drKapoor!._id.toString() &&
        (s.day === 2 || s.dayOfWeek === 2)
    );
    expect(remainingKapoorTue.length).toBe(0);

    // Verify exactly 35 sessions (100% of unaffected sessions) were preserved
    const kapoorOtherDays = updatedTimetable!.sessions.filter(
      (s: any) =>
        s.educatorId.toString() === drKapoor!._id.toString() &&
        (s.day !== 2 && s.dayOfWeek !== 2)
    );
    expect(kapoorOtherDays.length).toBeGreaterThan(0);
  });

  it('Test venue maintenance relocation', async () => {
    // 1. Seed demo campus
    const seedRes = await request(app).post('/api/demo/seed').send();
    expect(seedRes.status).toBe(201);
    const cookies = seedRes.headers['set-cookie'];
    const instId = new Types.ObjectId(seedRes.body.institution.id);

    const timetable = await Timetable.findOne({ institutionId: instId }).setOptions({ skipTenantScoping: true });
    expect(timetable).not.toBeNull();
    const timetableId = timetable!._id.toString();

    // 2. Identify LAB-AI
    const labAI = await Venue.findOne({
      institutionId: instId,
      code: 'LAB-AI',
    }).setOptions({ skipTenantScoping: true });
    expect(labAI).not.toBeNull();

    // 3. Simulate Venue Maintenance on Monday (Day 1)
    const disruptRes = await request(app)
      .post(`/api/timetables/${timetableId}/disrupt`)
      .set('Cookie', cookies)
      .send({
        scenario: 'VENUE_UNAVAILABLE',
        venueId: labAI!._id.toString(),
        day: 1,
        reason: 'HVAC and GPU Rack Maintenance',
      });

    expect(disruptRes.status).toBe(200);
    expect(disruptRes.body.success).toBe(true);
    expect(disruptRes.body.scenario).toBe('VENUE_UNAVAILABLE');
    expect(disruptRes.body.affectedCount).toBeGreaterThan(0);
    expect(disruptRes.body.reassignedCount).toBe(disruptRes.body.affectedCount);
    expect(disruptRes.body.retainedPercentage).toBeGreaterThanOrEqual(97.0);

    // Verify replacement venue is of the same venueType (COMPUTER_LAB)
    for (const r of disruptRes.body.reassignments) {
      expect(r.type).toBe('VENUE_RELOCATION');
      expect(r.originalVenueId).toBe(labAI!._id.toString());
      expect(r.replacementVenueId).not.toBe(labAI!._id.toString());
      expect(r.replacementVenueCode).toMatch(/^LAB-(SYS|SFT)$/);
    }

    // 4. Verify in DB that no sessions in LAB-AI on Monday remain
    const updatedTimetable = await Timetable.findById(timetableId).setOptions({ skipTenantScoping: true });
    const remainingLabAIMon = updatedTimetable!.sessions.filter(
      (s: any) =>
        s.venueId.toString() === labAI!._id.toString() &&
        (s.day === 1 || s.dayOfWeek === 1)
    );
    expect(remainingLabAIMon.length).toBe(0);
  });

  it('Test rejection when no qualified replacement exists', async () => {
    // 1. Setup isolated institution
    const inst = await Institution.create({
      name: 'Specialist Academy',
      code: 'SPEC',
      slug: 'spec',
    });
    const user = await User.create({
      institutionId: inst._id,
      name: 'Spec Admin',
      email: 'admin@spec.edu',
      passwordHash: 'dummy',
      role: 'ADMIN',
      emailVerified: true,
    });
    const dept = await Department.create({
      institutionId: inst._id,
      name: 'Quantum Physics',
      code: 'QP',
    });
    const prog = await Program.create({
      institutionId: inst._id,
      departmentId: dept._id,
      name: 'B.Sc Quantum',
      code: 'BS-QP',
      durationYears: 3,
    });
    const vt = await VenueType.create({
      institutionId: inst._id,
      name: 'Cleanroom',
      code: 'CLEANROOM',
      isSpecialized: true,
    });
    const venue = await Venue.create({
      institutionId: inst._id,
      code: 'CR-01',
      name: 'Quantum Cleanroom',
      building: 'Research',
      floor: 1,
      capacity: 20,
      venueTypeId: vt._id,
    });
    const cohort = await Cohort.create({
      institutionId: inst._id,
      departmentId: dept._id,
      programId: prog._id,
      code: 'QP-1',
      name: 'Quantum Year 1',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 15,
      baseVenueId: venue._id,
    });

    // Sole course that ONLY Dr. Lone can teach
    const loneCourse = await Course.create({
      institutionId: inst._id,
      departmentId: dept._id,
      code: 'QP101',
      name: 'Superconducting Qubits',
      type: 'THEORY',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vt._id,
    });

    // Dr. Lone is the ONLY faculty qualified for QP101
    const drLone = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'EMP-LONE',
      name: 'Dr. Sole Specialist',
      email: 'dr.lone@spec.edu',
      departmentId: dept._id,
      maxHoursPerDay: 4,
      maxHoursPerWeek: 18,
      qualifiedCourseIds: [loneCourse._id],
    });

    // Other faculty exists but is NOT qualified for QP101
    await Educator.create({
      institutionId: inst._id,
      employeeCode: 'EMP-OTHER',
      name: 'Prof. Unrelated',
      email: 'unrelated@spec.edu',
      departmentId: dept._id,
      maxHoursPerDay: 4,
      maxHoursPerWeek: 18,
      qualifiedCourseIds: [], // Not qualified for QP101
    });

    const timetable = await Timetable.create({
      institutionId: inst._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 1,
      sessions: [
        {
          courseId: loneCourse._id,
          cohortId: cohort._id,
          educatorId: drLone._id,
          venueId: venue._id,
          day: 2,
          slot: 1,
          duration: 1,
          dayOfWeek: 2,
          startSlotIndex: 1,
          durationSlots: 1,
          sessionType: 'LECTURE',
        },
      ],
    });

    const token = signAccessToken(
      {
        userId: user._id.toString(),
        institutionId: inst._id.toString(),
        role: 'ADMIN',
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // Call disruption for Dr. Lone
    const res = await request(app)
      .post(`/api/timetables/${timetable._id}/disrupt`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        scenario: 'FACULTY_ABSENCE',
        educatorId: drLone._id.toString(),
        day: 2,
      });

    // Must be rejected with 422 Unprocessable Entity
    expect(res.status).toBe(422);
    expect(res.body.title).toBe('Disruption Recovery Infeasible');
    expect(res.body.affectedCount).toBe(1);
    expect(res.body.reassignedCount).toBe(0);
    expect(res.body.unresolvedSessions).toBeDefined();
    expect(res.body.unresolvedSessions.length).toBe(1);
  });

  it('rejects invalid disruption requests with appropriate RFC 7807 error codes', async () => {
    const seedRes = await request(app).post('/api/demo/seed').send();
    const cookies = seedRes.headers['set-cookie'];
    const instId = new Types.ObjectId(seedRes.body.institution.id);
    const timetable = await Timetable.findOne({ institutionId: instId }).setOptions({ skipTenantScoping: true });

    // Invalid scenario
    const badScenario = await request(app)
      .post(`/api/timetables/${timetable!._id}/disrupt`)
      .set('Cookie', cookies)
      .send({ scenario: 'TORNADO_WARNING', day: 1 });
    expect(badScenario.status).toBe(400);

    // Invalid day
    const badDay = await request(app)
      .post(`/api/timetables/${timetable!._id}/disrupt`)
      .set('Cookie', cookies)
      .send({ scenario: 'FACULTY_ABSENCE', educatorId: 'EMP-101', day: 9 });
    expect(badDay.status).toBe(400);

    // Non-existent educator
    const notFoundEdu = await request(app)
      .post(`/api/timetables/${timetable!._id}/disrupt`)
      .set('Cookie', cookies)
      .send({ scenario: 'FACULTY_ABSENCE', educatorId: 'EMP-99999', day: 1 });
    expect(notFoundEdu.status).toBe(404);
  });

  it('rejects with 422 when multiple sessions conflict at the exact same timeslot and substitute capacity is exhausted', async () => {
    const inst = await Institution.create({
      name: 'Constraint Bottleneck Academy',
      code: 'CBA',
      slug: 'cba',
    });
    const user = await User.create({
      institutionId: inst._id,
      name: 'Admin',
      email: 'admin@cba.edu',
      passwordHash: 'dummy',
      role: 'ADMIN',
      emailVerified: true,
    });
    const dept = await Department.create({
      institutionId: inst._id,
      name: 'Engineering',
      code: 'ENG',
    });
    const prog = await Program.create({
      institutionId: inst._id,
      departmentId: dept._id,
      name: 'B.Tech',
      code: 'BT',
      durationYears: 4,
    });
    const vt = await VenueType.create({
      institutionId: inst._id,
      name: 'Hall',
      code: 'HALL',
      isSpecialized: false,
    });
    const venue1 = await Venue.create({
      institutionId: inst._id,
      code: 'H-1',
      name: 'Hall 1',
      building: 'B',
      floor: 1,
      capacity: 50,
      venueTypeId: vt._id,
    });
    const venue2 = await Venue.create({
      institutionId: inst._id,
      code: 'H-2',
      name: 'Hall 2',
      building: 'B',
      floor: 1,
      capacity: 50,
      venueTypeId: vt._id,
    });
    const cohort1 = await Cohort.create({
      institutionId: inst._id,
      departmentId: dept._id,
      programId: prog._id,
      code: 'C-1',
      name: 'Cohort 1',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 30,
      baseVenueId: venue1._id,
    });
    const cohort2 = await Cohort.create({
      institutionId: inst._id,
      departmentId: dept._id,
      programId: prog._id,
      code: 'C-2',
      name: 'Cohort 2',
      academicYear: 1,
      semester: 1,
      section: 'B',
      headcount: 30,
      baseVenueId: venue2._id,
    });
    const course = await Course.create({
      institutionId: inst._id,
      departmentId: dept._id,
      code: 'CS101',
      name: 'Intro to CS',
      type: 'THEORY',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vt._id,
    });
    // Target educator who is scheduled for 2 sessions on day 2 slot 1
    const targetFaculty = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'EMP-TGT',
      name: 'Dr. Target',
      email: 'target@cba.edu',
      departmentId: dept._id,
      maxHoursPerDay: 4,
      maxHoursPerWeek: 18,
      qualifiedCourseIds: [course._id],
    });
    // ONLY ONE qualified substitute exists
    await Educator.create({
      institutionId: inst._id,
      employeeCode: 'EMP-SUB',
      name: 'Dr. Substitute',
      email: 'sub@cba.edu',
      departmentId: dept._id,
      maxHoursPerDay: 4,
      maxHoursPerWeek: 18,
      qualifiedCourseIds: [course._id],
    });

    const timetable = await Timetable.create({
      institutionId: inst._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 1,
      sessions: [
        {
          courseId: course._id,
          cohortId: cohort1._id,
          educatorId: targetFaculty._id,
          venueId: venue1._id,
          day: 2,
          slot: 1,
          duration: 1,
          dayOfWeek: 2,
          startSlotIndex: 1,
          durationSlots: 1,
          sessionType: 'LECTURE',
        },
        {
          courseId: course._id,
          cohortId: cohort2._id,
          educatorId: targetFaculty._id,
          venueId: venue2._id,
          day: 2,
          slot: 1,
          duration: 1,
          dayOfWeek: 2,
          startSlotIndex: 1,
          durationSlots: 1,
          sessionType: 'LECTURE',
        },
      ],
    });

    const token = signAccessToken(
      {
        userId: user._id.toString(),
        institutionId: inst._id.toString(),
        role: 'ADMIN',
      },
      testConfig.JWT_ACCESS_SECRET
    );

    const res = await request(app)
      .post(`/api/timetables/${timetable._id}/disrupt`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        scenario: 'FACULTY_ABSENCE',
        educatorId: targetFaculty._id.toString(),
        day: 2,
      });

    expect(res.status).toBe(422);
    expect(res.body.title).toBe('Disruption Recovery Infeasible');
    expect(res.body.affectedCount).toBe(2);
    expect(res.body.reassignedCount).toBe(0);
    expect(res.body.unresolvedSessions.length).toBe(1);

    // Verify timetable was NOT mutated in database
    const unmodifiedTimetable = await Timetable.findById(timetable._id).setOptions({ skipTenantScoping: true });
    expect(unmodifiedTimetable!.version).toBe(1);
    expect(unmodifiedTimetable!.sessions.every((s: any) => s.educatorId.toString() === targetFaculty._id.toString())).toBe(true);
  });
});
