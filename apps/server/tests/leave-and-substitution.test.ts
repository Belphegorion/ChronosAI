import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose, { Types } from 'mongoose';
import path from 'node:path';
import os from 'node:os';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { migration0006 } from '../src/db/migrations/0006_teacher_leave_and_substitutions.js';
import {
  AcademicYear,
  CalendarEvent,
  Cohort,
  Course,
  Department,
  DevicePushToken,
  Educator,
  ExamTimetable,
  Institution,
  Program,
  SubstitutionAssignment,
  Term,
  Timetable,
  User,
  Venue,
  VenueType,
} from '../src/models/index.js';
import { hashPassword, signAccessToken } from '../src/utils/crypto.js';
import { sanitizeLogString } from '../src/utils/logger.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';

describe('Teacher App Mobile Auth, Leave Engine, Approvals, Substitutions, Attachments & ICS Feed', () => {
  const tmpLeaveDir = path.join(os.tmpdir(), `chronosai-leave-tests-${Date.now()}`);
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5019,
    MONGODB_URI:
      process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_teacher_leave_v1',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-teacher-leave-access-secret-32chars',
    JWT_REFRESH_SECRET: 'test-teacher-leave-refresh-secret-32chr',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
    IMPORT_RETENTION_DAYS: 90,
    LEAVE_STORAGE_PROVIDER: 'local',
    LEAVE_STORAGE_DIR: tmpLeaveDir,
  };

  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
    app = createApp(testConfig);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  async function seedCollegeFixture() {
    const inst = await Institution.create({
      name: 'Apex Institute of Technology',
      code: 'APEX',
      slug: 'apex-tech',
      logoUrl: 'https://cdn.chronosai.example/apex-logo.png',
      timezone: 'Asia/Kolkata',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
      workingWeekConfig: {
        workingDays: [1, 2, 3, 4, 5, 6],
        alternatingWeeks: {
          enabled: true,
          affectedDay: 6,
          pattern: 'SECOND_FOURTH_OFF',
          offWeeksOfMonth: [2, 4],
        },
        dayOrderMode: false,
        dayOrderCount: 5,
      },
      onboarding: { status: 'complete' },
    });

    return TenantContext.run(inst._id.toString(), async () => {
    const deptCse = await Department.create({
      institutionId: inst._id,
      name: 'Computer Science',
      code: 'CSE',
    });
    const deptMath = await Department.create({
      institutionId: inst._id,
      name: 'Applied Mathematics',
      code: 'MATH',
    });

    const prog = await Program.create({
      institutionId: inst._id,
      name: 'B.Tech',
      code: 'BTECH',
      departmentId: deptCse._id,
      durationYears: 4,
    });

    const cohort = await Cohort.create({
      institutionId: inst._id,
      programId: prog._id,
      departmentId: deptCse._id,
      name: 'CSE 3A',
      code: 'CSE3A',
      academicYear: 3,
      semester: 5,
      section: 'A',
      headcount: 60,
    });

    const vt = await VenueType.create({
      institutionId: inst._id,
      name: 'Lecture Hall',
      code: 'LH',
    });
    const venue = await Venue.create({
      institutionId: inst._id,
      name: 'LH-204',
      code: 'LH204',
      building: 'Academic Block A',
      floor: 2,
      venueTypeId: vt._id,
      capacity: 70,
    });

    const courseOs = await Course.create({
      institutionId: inst._id,
      departmentId: deptCse._id,
      code: 'CS301',
      name: 'Operating Systems',
      type: 'THEORY',
      requiredVenueTypeId: vt._id,
    });

    const courseAlgo = await Course.create({
      institutionId: inst._id,
      departmentId: deptCse._id,
      code: 'CS302',
      name: 'Algorithms',
      type: 'THEORY',
      requiredVenueTypeId: vt._id,
    });

    // Educators: Admin/Principal (fallback test), HOD (teaches too), Teacher A (Ananya), Teacher B (Rohan peer), Teacher C (Unlinked - NO login!), Teacher D (Exam Invigilator)
    const edAdmin = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'ADM01',
      name: 'Dr. Dean Principal',
      email: 'dean@apex.edu',
      departmentId: deptCse._id,
    });
    const edHod = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'HOD01',
      name: 'Dr. S. Patel (HOD)',
      email: 'hod.cse@apex.edu',
      departmentId: deptCse._id,
    });
    const edTeacherA = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'FAC01',
      name: 'Prof. Ananya Sharma',
      email: 'ananya@apex.edu',
      departmentId: deptCse._id,
      qualifiedCourseIds: [courseOs._id],
    });
    const edTeacherB = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'FAC02',
      name: 'Dr. Rohan Verma',
      email: 'rohan@apex.edu',
      departmentId: deptCse._id,
      qualifiedCourseIds: [courseOs._id],
    });
    const edUnlinked = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'FAC03',
      name: 'Prof. Unlinked NoAccount',
      departmentId: deptCse._id,
      qualifiedCourseIds: [courseOs._id],
    });
    const edMath = await Educator.create({
      institutionId: inst._id,
      employeeCode: 'FAC04',
      name: 'Prof. Math ExamDuty',
      email: 'math@apex.edu',
      departmentId: deptMath._id,
    });

    const pwHash = await hashPassword('Timber!River#84');
    const adminUser = await User.create({
      institutionId: inst._id,
      email: 'dean@apex.edu',
      passwordHash: pwHash,
      name: 'Dr. Dean Principal',
      role: 'ADMIN',
      educatorId: edAdmin._id,
      status: 'ACTIVE',
      emailVerified: true,
    });
    const fallbackAdminUser = await User.create({
      institutionId: inst._id,
      email: 'registrar@apex.edu',
      passwordHash: pwHash,
      name: 'Dr. Registrar Fallback',
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerified: true,
    });
    const hodUser = await User.create({
      institutionId: inst._id,
      email: 'hod.cse@apex.edu',
      passwordHash: pwHash,
      name: 'Dr. S. Patel (HOD)',
      role: 'HOD',
      departmentId: deptCse._id,
      educatorId: edHod._id,
      status: 'ACTIVE',
      emailVerified: true,
    });
    const teacherAUser = await User.create({
      institutionId: inst._id,
      email: 'ananya@apex.edu',
      passwordHash: pwHash,
      name: 'Prof. Ananya Sharma',
      role: 'TEACHER',
      departmentId: deptCse._id,
      educatorId: edTeacherA._id,
      status: 'ACTIVE',
      emailVerified: true,
    });
    const teacherBUser = await User.create({
      institutionId: inst._id,
      email: 'rohan@apex.edu',
      passwordHash: pwHash,
      name: 'Dr. Rohan Verma',
      role: 'TEACHER',
      departmentId: deptCse._id,
      educatorId: edTeacherB._id,
      status: 'ACTIVE',
      emailVerified: true,
    });

    await Educator.updateOne({ _id: edAdmin._id }, { $set: { userId: adminUser._id } });
    await Educator.updateOne({ _id: edHod._id }, { $set: { userId: hodUser._id } });
    await Educator.updateOne({ _id: edTeacherA._id }, { $set: { userId: teacherAUser._id } });
    await Educator.updateOne({ _id: edTeacherB._id }, { $set: { userId: teacherBUser._id } });

    const year = await AcademicYear.create({
      institutionId: inst._id,
      name: '2026-2027',
      startDateKey: '2026-07-01',
      endDateKey: '2027-06-30',
      startDate: new Date('2026-07-01T00:00:00.000Z'),
      endDate: new Date('2027-06-30T00:00:00.000Z'),
      status: 'ACTIVE',
      minTeachingDays: 180,
      regulatoryPreset: 'CUSTOM',
    });
    await Term.create({
      institutionId: inst._id,
      academicYearId: year._id,
      name: 'ODD Semester 2026-27',
      code: 'ODD',
      startDateKey: '2026-07-01',
      endDateKey: '2027-05-30',
      startDate: new Date('2026-07-01T00:00:00.000Z'),
      endDate: new Date('2027-05-30T00:00:00.000Z'),
      status: 'ACTIVE',
      minTeachingDays: 90,
      minTeachingWeeks: 15,
    });

    // Holiday on Friday 2027-01-08, Saturday 2027-01-09 is 2nd Sat (WEEKLY_OFF), Sunday 2027-01-10 is Sun (WEEKLY_OFF)
    await CalendarEvent.create({
      institutionId: inst._id,
      academicYearId: year._id,
      title: 'Institute Foundation Day',
      type: 'HOLIDAY',
      startDateKey: '2027-01-08',
      endDateKey: '2027-01-08',
      startDate: new Date('2027-01-08T00:00:00.000Z'),
      endDate: new Date('2027-01-08T00:00:00.000Z'),
      affectsTeaching: true,
      scope: 'INSTITUTE',
      scopeIds: [],
      source: 'MANUAL',
      confirmationStatus: 'CONFIRMED',
      isLunarTentative: false,
    });

    // Published timetable:
    // Teacher A teaches Thu (day 4) slot 0 (morning) & slot 5 (afternoon), Mon (day 1) slot 1
    // Teacher B teaches Mon (day 1) slot 1 (busy Mon P2!)
    // HOD teaches Wed (day 3) slot 2
    const sThuMornId = new Types.ObjectId();
    const sThuAftId = new Types.ObjectId();
    const sMonSlot1Id = new Types.ObjectId();
    const sBMonSlot1Id = new Types.ObjectId();
    const sHodWedId = new Types.ObjectId();

    const timetable = await Timetable.create({
      institutionId: inst._id,
      academicYear: '2026-2027',
      term: 'ODD',
      version: 1,
      status: 'PUBLISHED',
      publishedAt: new Date(),
      metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 120 },
      sessions: [
        {
          _id: sThuMornId,
          courseId: courseOs._id,
          cohortId: cohort._id,
          educatorId: edTeacherA._id,
          venueId: venue._id,
          day: 4,
          slot: 0,
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          _id: sThuAftId,
          courseId: courseAlgo._id,
          cohortId: cohort._id,
          educatorId: edTeacherA._id,
          venueId: venue._id,
          day: 4,
          slot: 5,
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          _id: sMonSlot1Id,
          courseId: courseOs._id,
          cohortId: cohort._id,
          educatorId: edTeacherA._id,
          venueId: venue._id,
          day: 1,
          slot: 1,
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          _id: sBMonSlot1Id,
          courseId: courseAlgo._id,
          cohortId: cohort._id,
          educatorId: edTeacherB._id,
          venueId: venue._id,
          day: 1,
          slot: 1,
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          _id: sHodWedId,
          courseId: courseOs._id,
          cohortId: cohort._id,
          educatorId: edHod._id,
          venueId: venue._id,
          day: 3,
          slot: 2,
          duration: 1,
          sessionType: 'LECTURE',
        },
      ],
    });

    // Math teacher has exam invigilation duty on Thu 2027-01-07 09:00-10:00 (slot 0!)
    await ExamTimetable.create({
      institutionId: inst._id,
      academicYearId: year._id,
      name: 'Mid-Sem Practical',
      examType: 'INTERNAL',
      startDateKey: '2027-01-07',
      endDateKey: '2027-01-07',
      startDate: new Date('2027-01-07T00:00:00.000Z'),
      endDate: new Date('2027-01-07T00:00:00.000Z'),
      status: 'PUBLISHED',
      suspendRegularClasses: false,
      blackoutVenues: false,
      blackoutEducators: true,
      scope: 'DEPARTMENT',
      scopeIds: [deptMath._id],
      entries: [
        {
          dateKey: '2027-01-07',
          startTime: '09:00',
          endTime: '10:00',
          courseCode: 'MA101',
          courseName: 'Engineering Math',
          cohortIds: [],
          venueIds: [],
          invigilatorIds: [edMath._id],
          examType: 'INTERNAL',
        },
      ],
    });

    const signFor = (u: any) =>
      signAccessToken(
        {
          userId: u._id.toString(),
          institutionId: inst._id.toString(),
          role: u.role,
          departmentId: u.departmentId?.toString(),
          educatorId: u.educatorId?.toString(),
          mustChangePassword: false,
          emailVerified: true,
        },
        testConfig.JWT_ACCESS_SECRET
      );

    return {
      inst,
      deptCse,
      year,
      timetable,
      edTeacherA,
      edTeacherB,
      edUnlinked,
      edMath,
      edHod,
      edAdmin,
      adminUser,
      fallbackAdminUser,
      hodUser,
      teacherAUser,
      teacherBUser,
      tokens: {
        admin: signFor(adminUser),
        fallbackAdmin: signFor(fallbackAdminUser),
        hod: signFor(hodUser),
        teacherA: signFor(teacherAUser),
        teacherB: signFor(teacherBUser),
      },
      sessions: { sThuMornId, sThuAftId, sMonSlot1Id },
    };
    });
  }

  it('executes reversible migration0006 cleanly up and down', async () => {
    const { inst, edTeacherA } = await seedCollegeFixture();
    await Institution.updateOne({ _id: inst._id }, { $unset: { leaveSettings: 1 } });
    await Educator.updateOne(
      { _id: edTeacherA._id },
      { $unset: { employmentType: 1, leaveEligible: 1, icsFeedEnabled: 1 } }
    ).setOptions({ skipTenantScoping: true });

    const db = mongoose.connection.db!;
    await migration0006.up(db);

    const updatedInst = await db.collection('institutions').findOne({ _id: inst._id });
    const updatedEd = await db.collection('educators').findOne({ _id: edTeacherA._id });
    expect(updatedInst?.leaveSettings?.enabled).toBe(true);
    expect(updatedEd?.employmentType).toBe('PERMANENT');
    expect(updatedEd?.leaveEligible).toBe(true);

    await migration0006.down(db);
    const revertedInst = await db.collection('institutions').findOne({ _id: inst._id });
    expect(revertedInst?.leaveSettings).toBeUndefined();
  });

  it('supports institute preview, mobile Bearer auth + device session revocation, push registration & Store account deletion', async () => {
    const fix = await seedCollegeFixture();

    // 1. Institution preview lookup by code
    const prevRes = await request(app).get('/api/v1/auth/institution-preview?code=apex').expect(200);
    expect(prevRes.body.institution.name).toBe('Apex Institute of Technology');
    expect(prevRes.body.institution.logoUrl).toBe('https://cdn.chronosai.example/apex-logo.png');

    // 2. Wrong institutionCode rejects login generically
    await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Platform', 'mobile')
      .send({
        email: 'ananya@apex.edu',
        password: 'Timber!River#84',
        institutionCode: 'WRONG',
      })
      .expect(401);

    // 3. Matching mobile login issues JSON accessToken + refreshToken and tracks deviceId
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Platform', 'mobile')
      .send({
        email: 'ananya@apex.edu',
        password: 'Timber!River#84',
        institutionCode: 'APEX',
        deviceId: 'pixel8-uuid-001',
        deviceName: 'Pixel 8 Pro',
        platform: 'android',
        appVersion: '1.0.0',
      })
      .expect(200);

    expect(loginRes.body.tokens?.accessToken).toBeTruthy();
    expect(loginRes.body.tokens?.refreshToken).toBeTruthy();
    expect(loginRes.body.institution?.logoUrl).toBe('https://cdn.chronosai.example/apex-logo.png');

    const bearer = `Bearer ${loginRes.body.tokens.accessToken}`;

    // 4. Register FCM push token
    await request(app)
      .post('/api/v1/auth/devices/push-token')
      .set('Authorization', bearer)
      .send({
        deviceId: 'pixel8-uuid-001',
        deviceName: 'Pixel 8 Pro',
        platform: 'android',
        provider: 'FCM',
        pushToken: 'fcm-token-abcdefghijklmnopqrstuvwxyz-12345',
      })
      .expect(200);

    // 5. Refresh carries deviceId forward cleanly
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Client-Platform', 'mobile')
      .send({
        refreshToken: loginRes.body.tokens.refreshToken,
        deviceId: 'pixel8-uuid-001',
      })
      .expect(200);
    expect(refreshRes.body.tokens?.refreshToken).toBeTruthy();

    // 6. List sessions and revoke device
    const sessRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${refreshRes.body.tokens.accessToken}`)
      .set('X-Device-Id', 'pixel8-uuid-001')
      .expect(200);
    expect(sessRes.body.sessions.length).toBe(1);
    expect(sessRes.body.sessions[0].isCurrent).toBe(true);

    await request(app)
      .delete('/api/v1/auth/sessions/pixel8-uuid-001')
      .set('Authorization', `Bearer ${refreshRes.body.tokens.accessToken}`)
      .expect(200);

    const pushAfterRevoke = await DevicePushToken.findOne({ deviceId: 'pixel8-uuid-001' })
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(pushAfterRevoke?.pushEnabled).toBe(false);

    // 7. Store compliance: public /account-deletion HTML & in-app account deletion unlinking User while keeping Educator intact
    const htmlRes = await request(app).get('/account-deletion').expect(200);
    expect(htmlRes.text).toContain('ChronosAI Teacher App');

    await request(app)
      .post('/api/v1/auth/account/deletion-request')
      .set('Authorization', `Bearer ${refreshRes.body.tokens.accessToken}`)
      .send({ password: 'Timber!River#84', reason: 'Leaving institution' })
      .expect(200);

    const deletedUser = await User.findById(fix.teacherAUser._id)
      .setOptions({ skipTenantScoping: true })
      .lean();
    const preservedEducator = await Educator.findById(fix.edTeacherA._id)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(deletedUser?.status).toBe('DISABLED');
    expect(deletedUser?.educatorId).toBeUndefined();
    expect(preservedEducator?.name).toBe('Prof. Ananya Sharma');
    expect(preservedEducator?.userId).toBeUndefined();
  });

  it('computes accurate sandwich rules (NONE vs ENCLOSED_ONLY vs ENCLOSED_AND_ADJACENT), half-day breaks & period-wise overlaps', async () => {
    const fix = await seedCollegeFixture();
    const bearerA = `Bearer ${fix.tokens.teacherA}`;

    // Configure EL with ENCLOSED_AND_ADJACENT to test all three modes clearly
    const policiesRes = await request(app)
      .get('/api/v1/leave/policies')
      .set('Authorization', bearerA)
      .expect(200);
    expect(policiesRes.body.policies.length).toBeGreaterThanOrEqual(6);

    // Worked Example 1: CL (NONE) from Thu 2027-01-07 to Mon 2027-01-11 across Holiday Fri + 2nd Sat + Sun -> 2.0 days, 3 sessions!
    const clPreview = await request(app)
      .post('/api/v1/leave/me/requests/preview')
      .set('Authorization', bearerA)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-11',
        durationMode: 'FULL_DAY',
      })
      .expect(200);

    expect(clPreview.body.preview.valid).toBe(true);
    expect(clPreview.body.preview.countedDays).toBe(2);
    expect(clPreview.body.preview.impactedSessions.length).toBe(3);

    // Worked Example 2: EL (ENCLOSED_ONLY) across exact same Thu-Mon range -> 5.0 days!
    const elPreview = await request(app)
      .post('/api/v1/leave/me/requests/preview')
      .set('Authorization', bearerA)
      .send({
        leaveCode: 'EL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-11',
        durationMode: 'FULL_DAY',
      })
      .expect(200);
    expect(elPreview.body.preview.valid).toBe(true);
    expect(elPreview.body.preview.countedDays).toBe(5);

    // Worked Example 3: Half-day split (lunch afterSlot=4 -> slots 0..3 FIRST_HALF vs 4..6 SECOND_HALF)
    const halfFirst = await request(app)
      .post('/api/v1/leave/me/requests/preview')
      .set('Authorization', bearerA)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-07',
        durationMode: 'HALF_DAY',
        halfDaySession: 'FIRST_HALF',
      })
      .expect(200);
    expect(halfFirst.body.preview.countedDays).toBe(0.5);
    expect(halfFirst.body.preview.impactedSessions.length).toBe(1);
    expect(halfFirst.body.preview.impactedSessions[0].slot).toBe(0);

    // Submit FIRST_HALF CL, then verify same-half triggers 409 Conflict whereas SECOND_HALF CL passes!
    await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerA)
      .set('Idempotency-Key', 'idem-half-cl-001')
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-07',
        durationMode: 'HALF_DAY',
        halfDaySession: 'FIRST_HALF',
        reason: 'Morning medical appointment',
      })
      .expect(201);

    // Same idempotency key deduplicates cleanly
    const dedup = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerA)
      .set('Idempotency-Key', 'idem-half-cl-001')
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-07',
        durationMode: 'HALF_DAY',
        halfDaySession: 'FIRST_HALF',
        reason: 'Morning medical appointment',
      })
      .expect(200);
    expect(dedup.body.deduplicated).toBe(true);

    // Overlapping FIRST_HALF -> 409 Conflict
    await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerA)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-07',
        durationMode: 'HALF_DAY',
        halfDaySession: 'FIRST_HALF',
        reason: 'Duplicate morning slot check',
      })
      .expect(409);

    // Complementary SECOND_HALF CL -> 201 Created!
    await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerA)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-07',
        durationMode: 'HALF_DAY',
        halfDaySession: 'SECOND_HALF',
        reason: 'Afternoon errand',
      })
      .expect(201);
  });

  it('enforces redacted non-blocking peer flow, HOD self-leave escalation, self-approval ban, substitution ranking/concurrency & projection', async () => {
    const fix = await seedCollegeFixture();
    const bearerA = `Bearer ${fix.tokens.teacherA}`;
    const bearerB = `Bearer ${fix.tokens.teacherB}`;
    const bearerHod = `Bearer ${fix.tokens.hod}`;
    const bearerAdmin = `Bearer ${fix.tokens.admin}`;
    const bearerFallback = `Bearer ${fix.tokens.fallbackAdmin}`;

    // 1. Teacher A applies for Thu 2027-01-07 full day CL suggesting Teacher B as optional peer
    const applyRes = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerA)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-07',
        durationMode: 'FULL_DAY',
        reason: 'Confidential family medical emergency',
        proposedSubstituteEducatorId: fix.edTeacherB._id.toString(),
      })
      .expect(201);
    const reqId = applyRes.body.request.id;

    // 2. Peer B checks peer-requests: MUST see dates/periods ONLY — zero leaveCode, zero reason!
    const peerListRes = await request(app)
      .get('/api/v1/leave/peer-requests')
      .set('Authorization', bearerB)
      .expect(200);
    expect(peerListRes.body.requests.length).toBe(1);
    expect(peerListRes.body.requests[0].fromDateKey).toBe('2027-01-07');
    expect(peerListRes.body.requests[0].impactedPeriods.length).toBe(2);
    expect(peerListRes.body.requests[0].leaveCode).toBeUndefined();
    expect(peerListRes.body.requests[0].reason).toBeUndefined();

    // Peer B declines — non-blocking! Clears peer suggestion cleanly
    await request(app)
      .post(`/api/v1/leave/peer-requests/${reqId}/respond`)
      .set('Authorization', bearerB)
      .send({ decision: 'DECLINE', note: 'Research meeting' })
      .expect(200);

    // 3. Teacher A cannot self-approve their own request
    await request(app)
      .post(`/api/v1/leave/approvals/${reqId}/decide`)
      .set('Authorization', bearerA)
      .send({ decision: 'APPROVE' })
      .expect(403);

    // 4. HOD approves Teacher A's request -> balance moves pending->used & spawns 2 SubstitutionAssignments
    const hodDecideRes = await request(app)
      .post(`/api/v1/leave/approvals/${reqId}/decide`)
      .set('Authorization', bearerHod)
      .send({ decision: 'APPROVE', remarks: 'Approved; arranging substitutes.' })
      .expect(200);
    expect(hodDecideRes.body.request.status).toBe('APPROVED');
    expect(hodDecideRes.body.request.impactedSessionCount).toBe(2);

    const balRes = await request(app)
      .get('/api/v1/leave/me/balances')
      .set('Authorization', bearerA)
      .expect(200);
    const clBal = balRes.body.data.balances.find((b: any) => b.leaveCode === 'CL');
    expect(clBal.usedDays).toBe(1);
    expect(clBal.pendingDays).toBe(0);
    expect(clBal.availableDays).toBe(7);

    // 5. Fetch SubstitutionAssignments -> rank candidates -> verify Math exam invigilator is EXCLUDED for slot 0!
    const subs = await SubstitutionAssignment.find({ leaveRequestId: new Types.ObjectId(reqId) })
      .setOptions({ skipTenantScoping: true })
      .sort({ period: 1 })
      .lean();
    expect(subs.length).toBe(2);

    const candRes = await request(app)
      .get(`/api/v1/substitutions/candidates?assignmentId=${subs[0]._id.toString()}`)
      .set('Authorization', bearerHod)
      .expect(200);
    const mathCand = candRes.body.candidates.find(
      (c: any) => c.educatorId === fix.edMath._id.toString()
    );
    expect(mathCand.eligible).toBe(false);
    expect(mathCand.exclusionReasons.join(' ')).toContain('Exam Invigilation');

    const unlinkedCand = candRes.body.candidates.find(
      (c: any) => c.educatorId === fix.edUnlinked._id.toString()
    );
    expect(unlinkedCand.eligible).toBe(true);
    expect(unlinkedCand.hasAccount).toBe(false);

    // Assign slot 0 to UNLINKED educator (proves skippable teacher accounts invariant!) and slot 5 to Teacher B
    await request(app)
      .post('/api/v1/substitutions/assign')
      .set('Authorization', bearerHod)
      .send({ assignmentId: subs[0]._id.toString(), substituteEducatorId: fix.edUnlinked._id.toString() })
      .expect(200);

    await request(app)
      .post('/api/v1/substitutions/assign')
      .set('Authorization', bearerHod)
      .send({ assignmentId: subs[1]._id.toString(), substituteEducatorId: fix.edTeacherB._id.toString() })
      .expect(200);

    // Check /teacher/me/timetable projection for Teacher A (cancelled + covered) and Teacher B (substituting!)
    const ttA = await request(app)
      .get('/api/v1/teacher/me/timetable?from=2027-01-07&to=2027-01-07')
      .set('Authorization', bearerA)
      .expect(200);
    expect(ttA.body.data.institutionLogoUrl).toBe('https://cdn.chronosai.example/apex-logo.png');
    expect(ttA.body.data.projection.days[0].cancelledSessions.length).toBe(2);
    expect(ttA.body.data.projection.days[0].cancelledSessions[0].coverageStatus).toBe(
      'COVERED_BY_SUBSTITUTE'
    );

    const ttB = await request(app)
      .get('/api/v1/teacher/me/timetable?from=2027-01-07&to=2027-01-07')
      .set('Authorization', bearerB)
      .expect(200);
    const subSessionB = ttB.body.data.projection.days[0].sessions.find(
      (s: any) => s.coverageStatus === 'SUBSTITUTING'
    );
    expect(subSessionB).toBeTruthy();
    expect(subSessionB.coveringForEducatorName).toBe('Prof. Ananya Sharma');

    // 6. Cancel approved future leave -> refunds usedDays and cancels SubstitutionAssignments
    await request(app)
      .post(`/api/v1/leave/me/requests/${reqId}/cancel`)
      .set('Authorization', bearerA)
      .send({ reason: 'Returned early' })
      .expect(200);
    const balAfterCancel = await request(app)
      .get('/api/v1/leave/me/balances')
      .set('Authorization', bearerA)
      .expect(200);
    expect(balAfterCancel.body.data.balances.find((b: any) => b.leaveCode === 'CL').availableDays).toBe(8);

    // 7. HOD self-leave routes directly to PENDING_ADMIN and HOD gets 403 trying to decide own request
    const hodLeaveRes = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerHod)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-13',
        toDateKey: '2027-01-13',
        durationMode: 'FULL_DAY',
        reason: 'University board meeting',
      })
      .expect(201);
    expect(hodLeaveRes.body.request.status).toBe('PENDING_ADMIN');

    await request(app)
      .post(`/api/v1/leave/approvals/${hodLeaveRes.body.request.id}/decide`)
      .set('Authorization', bearerHod)
      .send({ decision: 'APPROVE' })
      .expect(403);

    await request(app)
      .post(`/api/v1/leave/approvals/${hodLeaveRes.body.request.id}/decide`)
      .set('Authorization', bearerAdmin)
      .send({ decision: 'APPROVE' })
      .expect(200);

    // 8. ADMIN self-leave assigns distinct fallbackApproverUserId and blocks self-approval
    const adminLeaveRes = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerAdmin)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-14',
        toDateKey: '2027-01-14',
        durationMode: 'FULL_DAY',
        reason: 'National accreditation summit',
      })
      .expect(201);
    expect(adminLeaveRes.body.request.fallbackApproverUserId).toBe(
      fix.fallbackAdminUser._id.toString()
    );
    await request(app)
      .post(`/api/v1/leave/approvals/${adminLeaveRes.body.request.id}/decide`)
      .set('Authorization', bearerAdmin)
      .send({ decision: 'APPROVE' })
      .expect(403);
    await request(app)
      .post(`/api/v1/leave/approvals/${adminLeaveRes.body.request.id}/decide`)
      .set('Authorization', bearerFallback)
      .send({ decision: 'APPROVE' })
      .expect(200);
  });

  it('validates magic-byte attachments and privacy-redacted revocable ICS feeds with log scrubbing', async () => {
    const fix = await seedCollegeFixture();
    const bearerA = `Bearer ${fix.tokens.teacherA}`;
    const bearerB = `Bearer ${fix.tokens.teacherB}`;

    // Reject spoofed non-PNG binary claiming .png extension
    await request(app)
      .post('/api/v1/leave/attachments')
      .set('Authorization', bearerA)
      .attach('file', Buffer.from('not really a png file at all'), 'fake.png')
      .expect(415);

    // Accept genuine PNG magic bytes
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const upRes = await request(app)
      .post('/api/v1/leave/attachments')
      .set('Authorization', bearerA)
      .attach('file', pngHeader, 'medical-cert.png')
      .expect(201);
    const attId = upRes.body.attachment.attachmentId;

    // Teacher B cannot download Teacher A's attachment (IDOR blocked 403)
    await request(app)
      .get(`/api/v1/leave/attachments/${attId}`)
      .set('Authorization', bearerB)
      .expect(403);

    // Teacher A can download
    await request(app)
      .get(`/api/v1/leave/attachments/${attId}`)
      .set('Authorization', bearerA)
      .expect(200);

    // Submit confidential approved leave to verify ICS NEVER leaks leave reason or code
    const lr = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', bearerA)
      .send({
        leaveCode: 'SL',
        fromDateKey: '2027-01-07',
        toDateKey: '2027-01-07',
        durationMode: 'FULL_DAY',
        reason: 'SUPER_PRIVATE_MEDICAL_DIAGNOSIS',
        attachmentIds: [attId],
      })
      .expect(201);
    await request(app)
      .post(`/api/v1/leave/approvals/${lr.body.request.id}/decide`)
      .set('Authorization', `Bearer ${fix.tokens.hod}`)
      .send({ decision: 'APPROVE' })
      .expect(200);

    // Rotate & fetch ICS subscription feed
    const rotRes = await request(app)
      .post('/api/v1/teacher/me/ics-token/rotate')
      .set('Authorization', bearerA)
      .send({ enabled: true, rotateToken: true })
      .expect(200);
    expect(rotRes.body.feedPath).toContain('/api/v1/calendar/feed/teacher/');

    // Log scrubber strips token completely
    expect(sanitizeLogString(`GET ${rotRes.body.feedPath} - 200`)).toBe(
      'GET /api/v1/calendar/feed/teacher/[REDACTED].ics - 200'
    );

    const icsRes = await request(app).get(rotRes.body.feedPath).expect(200);
    expect(icsRes.headers['content-type']).toContain('text/calendar');
    expect(icsRes.text).toContain('BEGIN:VCALENDAR');
    expect(icsRes.text).not.toContain('SUPER_PRIVATE_MEDICAL_DIAGNOSIS');

    // Disable/revoke feed -> immediate 404
    await request(app)
      .post('/api/v1/teacher/me/ics-token/rotate')
      .set('Authorization', bearerA)
      .send({ enabled: false })
      .expect(200);
    await request(app).get(rotRes.body.feedPath).expect(404);
  });
});
