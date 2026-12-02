import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import type { EnvConfig } from '@chronosai/shared-types';
import { TeacherPasswordSchema, validateTeacherPasswordContext } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  AcademicYear,
  AuditLog,
  Cohort,
  Course,
  Department,
  ExamTimetable,
  Institution,
  Program,
  RefreshToken,
  Timetable,
  User,
  Venue,
  VenueType,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';
import { sanitizeLogData } from '../src/utils/logger.js';

describe('Feature 3: Skippable Teacher Accounts, NIST SP 800-63B Policy, Lockout, RBAC & Teacher Self-Service IDOR Protection', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5014,
    MONGODB_URI:
      process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_teachers_feature3',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-teacher-access-secret-32-chars!!',
    JWT_REFRESH_SECRET: 'test-teacher-refresh-secret-32-chars!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
    ENABLE_DNS_MX_CHECK: false,
  };

  const app = createApp(testConfig);

  let instId: string;
  let deptCseId: string;
  let deptEceId: string;
  let adminToken: string;
  let hodCseToken: string;
  let venueId: string;
  let cohortId: string;
  let courseId: string;

  async function seedFixture() {
    const inst = await Institution.create({
      name: 'Horizon Polytechnic',
      code: 'HPT',
      slug: `hpt-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
      onboarding: { status: 'complete' },
    });
    instId = inst._id.toString();

    const [dCse, dEce] = await Department.create([
      { institutionId: inst._id, code: 'CSE', name: 'Computer Science' },
      { institutionId: inst._id, code: 'ECE', name: 'Electronics' },
    ]);
    deptCseId = dCse._id.toString();
    deptEceId = dEce._id.toString();

    const prog = await Program.create({
      institutionId: inst._id,
      departmentId: dCse._id,
      name: 'B.Tech CSE',
      code: 'BTCSE',
      durationYears: 4,
    });

    const vt = await VenueType.create({
      institutionId: inst._id,
      code: 'LECTURE_HALL',
      name: 'Lecture Hall',
    });

    const v = await Venue.create({
      institutionId: inst._id,
      code: 'LH-101',
      name: 'Lecture Hall 101',
      building: 'Block A',
      floor: 1,
      capacity: 60,
      venueTypeId: vt._id,
    });
    venueId = v._id.toString();

    const c = await Cohort.create({
      institutionId: inst._id,
      departmentId: dCse._id,
      programId: prog._id,
      code: 'CSE-1A',
      name: 'CSE Year 1 Section A',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 60,
    });
    cohortId = c._id.toString();

    const cr = await Course.create({
      institutionId: inst._id,
      departmentId: dCse._id,
      code: 'CS101',
      name: 'Programming Fundamentals',
      type: 'THEORY',
      requiredVenueTypeId: vt._id,
    });
    courseId = cr._id.toString();

    const admin = await User.create({
      institutionId: inst._id,
      email: 'admin@hpt.edu',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$stub$stub',
      name: 'Principal Admin',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    const hod = await User.create({
      institutionId: inst._id,
      email: 'hod-cse@hpt.edu',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$stub$stub',
      name: 'HOD CSE',
      role: 'HOD',
      departmentId: dCse._id,
      status: 'ACTIVE',
    });

    adminToken = signAccessToken(
      { userId: admin._id.toString(), institutionId: instId, role: 'ADMIN' },
      testConfig.JWT_ACCESS_SECRET
    );
    hodCseToken = signAccessToken(
      {
        userId: hod._id.toString(),
        institutionId: instId,
        role: 'HOD',
        departmentId: deptCseId,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    await AcademicYear.create({
      institutionId: inst._id,
      name: '2026-2027',
      startDateKey: '2026-07-01',
      endDateKey: '2027-04-30',
      minTeachingDays: 180,
      status: 'ACTIVE',
    });
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await Promise.all(
      Object.values(mongoose.models).map((m) => m.collection.deleteMany({}).catch(() => undefined))
    );
    await seedFixture();
  });

  it('enforces NIST SP 800-63B teacher password policy (spaces & Unicode allowed, breached & context blocked)', () => {
    // Space-separated passphrase without uppercase/symbols passes!
    expect(TeacherPasswordSchema.safeParse('chai aur code 2026').success).toBe(true);
    // Non-ASCII Unicode passphrase >= 10 chars passes!
    expect(TeacherPasswordSchema.safeParse('गंगा नदी पाठशाला २०२६').success).toBe(true);

    // Breached / repetitive / short passwords fail!
    expect(TeacherPasswordSchema.safeParse('short').success).toBe(false);
    expect(TeacherPasswordSchema.safeParse('password123').success).toBe(false);
    expect(TeacherPasswordSchema.safeParse('1234567890').success).toBe(false);
    expect(TeacherPasswordSchema.safeParse('aaaaaaaaaa').success).toBe(false);

    // Context check rejects name, email local-part, and institution code
    expect(
      validateTeacherPasswordContext('meera nair teaches 2026', {
        name: 'Dr. Meera Nair',
        email: 'mnair@hpt.edu',
        institutionCode: 'HPT',
      }).valid
    ).toBe(false);
    expect(
      validateTeacherPasswordContext('campus hpt schedule 99', {
        name: 'Dr. Meera Nair',
        email: 'mnair@hpt.edu',
        institutionCode: 'HPT',
      }).valid
    ).toBe(false);
    expect(
      validateTeacherPasswordContext('autumn library leaves 77', {
        name: 'Dr. Meera Nair',
        email: 'mnair@hpt.edu',
        institutionCode: 'HPT',
      }).valid
    ).toBe(true);
  });

  it('supports Skip Accounts for Now (Schedule-Only) with zero emails and zero TEACHER User accounts created', async () => {
    // Direct Educator creation without email succeeds multiple times (partial unique index allows omitted emails)
    const e1 = await request(app)
      .post('/api/v1/educators')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeCode: 'FAC-101', name: 'Prof. No Email A', departmentId: deptCseId });
    const e2 = await request(app)
      .post('/api/v1/educators')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ employeeCode: 'FAC-102', name: 'Prof. No Email B', departmentId: deptCseId, email: '' });

    expect(e1.status).toBe(201);
    expect(e2.status).toBe(201);
    expect(e1.body.email).toBeUndefined();
    expect(e2.body.email).toBeUndefined();

    // Bulk provision with skipAccounts=true creates Educators ONLY without creating login accounts
    const skipRes = await request(app)
      .post('/api/v1/teachers/provision')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        skipAccounts: true,
        teachers: [
          { name: 'Prof. Skip One', departmentId: deptCseId, accountMode: 'GENERATE_TEMP', email: 'skip1@hpt.edu' },
          { name: 'Prof. Skip Two', departmentId: deptCseId, accountMode: 'NONE' },
        ],
      });

    expect(skipRes.status).toBe(200);
    expect(skipRes.body.summary.skippedAccounts).toBe(true);
    expect(skipRes.body.summary.accountsCreatedCount).toBe(0);
    expect(skipRes.body.summary.scheduleOnlyCount).toBe(2);
    expect(skipRes.body.credentials).toHaveLength(0);

    const teacherUsersCount = await User.countDocuments({ role: 'TEACHER' }).setOptions({
      skipTenantScoping: true,
    });
    expect(teacherUsersCount).toBe(0);

    // Selecting GENERATE_TEMP without skipAccounts and without email fails cleanly (422)
    const missingEmailRes = await request(app)
      .post('/api/v1/teachers/provision')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        skipAccounts: false,
        teachers: [{ name: 'No Mail Account', departmentId: deptCseId, accountMode: 'GENERATE_TEMP' }],
      });
    expect(missingEmailRes.status).toBe(422);
  });

  it('provisions GENERATE_TEMP & INVITE_LINK accounts, forces first-login changePassword rotation, and lets INVITE_LINK set NIST passphrase', async () => {
    const provRes = await request(app)
      .post('/api/v1/teachers/provision')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        skipAccounts: false,
        teachers: [
          {
            employeeCode: 'FAC-201',
            name: 'Dr. Kavita Joshi',
            departmentId: deptCseId,
            email: 'kavita@hpt.edu',
            accountMode: 'GENERATE_TEMP',
          },
          {
            employeeCode: 'FAC-202',
            name: 'Prof. Arjun Mehta',
            departmentId: deptCseId,
            email: 'arjun@hpt.edu',
            accountMode: 'INVITE_LINK',
          },
        ],
      });

    expect(provRes.status).toBe(200);
    expect(provRes.body.summary.accountsCreatedCount).toBe(2);
    expect(provRes.body.oneTimeCsvContent).toContain('FAC-201');

    const tempCred = provRes.body.credentials.find((c: any) => c.email === 'kavita@hpt.edu');
    const inviteCred = provRes.body.credentials.find((c: any) => c.email === 'arjun@hpt.edu');
    expect(tempCred?.tempPassword?.length).toBeGreaterThanOrEqual(12);
    expect(inviteCred?.debugInviteToken).toBeTruthy();

    // Ensure User passwordHash in DB is Argon2id hashed, not plaintext
    const kavitaUser = await User.findOne({ email: 'kavita@hpt.edu' })
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(kavitaUser?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(kavitaUser?.mustChangePassword).toBe(true);

    // Verify sanitizeLogData redacts tempPassword / password cleanly
    expect(sanitizeLogData({ tempPassword: tempCred.tempPassword }).tempPassword).toBe('[REDACTED]');

    // Login as Kavita -> gets mustChangePassword: true
    const agent = request.agent(app);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: 'kavita@hpt.edu', password: tempCred.tempPassword });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('TEACHER');
    expect(loginRes.body.user.mustChangePassword).toBe(true);

    // Reuse same temp password must fail with 422
    const reuseRes = await agent
      .post('/api/v1/auth/change-password')
      .send({ currentPassword: tempCred.tempPassword, newPassword: tempCred.tempPassword });
    expect(reuseRes.status).toBe(422);

    // Change to a clean NIST passphrase (no uppercase/symbols!)
    const chgRes = await agent
      .post('/api/v1/auth/change-password')
      .send({ currentPassword: tempCred.tempPassword, newPassword: 'green river morning light' });
    expect(chgRes.status).toBe(200);
    expect(chgRes.body.mustChangePassword).toBe(false);

    const meAfter = await agent.get('/api/v1/auth/me');
    expect(meAfter.status).toBe(200);
    expect(meAfter.body.user.mustChangePassword).toBe(false);

    // Arjun accepts INVITE_LINK via /reset-password using space-separated NIST passphrase (valid because role === TEACHER!)
    const arjunReset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: inviteCred.debugInviteToken, newPassword: 'silver mountain winter breeze' });
    expect(arjunReset.status).toBe(200);

    const arjunLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'arjun@hpt.edu', password: 'silver mountain winter breeze' });
    expect(arjunLogin.status).toBe(200);
    expect(arjunLogin.body.user.status).toBe('ACTIVE');
  });

  it('imports bulk teacher CSV/XLSX credentials purely in-memory without leaking passwords', async () => {
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet('Faculty');
    s.addRow(['EmployeeCode', 'Name', 'Email', 'Department', 'AccountMode', 'Password']);
    s.addRow(['FAC-301', 'Dr. Ritu Verma', 'ritu@hpt.edu', 'CSE', 'ADMIN_SET', 'blue ocean waves 2026']);
    s.addRow(['FAC-302', 'Prof. Optional Mail', '', 'CSE', 'NONE', '']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const dryRes = await request(app)
      .post('/api/v1/teachers/provision/upload?dryRun=true')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', buf, 'faculty-bulk.xlsx');
    expect(dryRes.status).toBe(200);
    expect(dryRes.body.count).toBe(2);
    // Plaintext password never echoed back in dryRun preview
    expect(JSON.stringify(dryRes.body)).not.toContain('blue ocean waves 2026');

    const commitBulk = await request(app)
      .post('/api/v1/teachers/provision/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', buf, 'faculty-bulk.xlsx');
    expect(commitBulk.status).toBe(200);
    expect(commitBulk.body.summary.accountsCreatedCount).toBe(1);
    expect(commitBulk.body.summary.scheduleOnlyCount).toBe(1);

    const loginBulkTeacher = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ritu@hpt.edu', password: 'blue ocean waves 2026' });
    expect(loginBulkTeacher.status).toBe(200);
    expect(loginBulkTeacher.body.user.mustChangePassword).toBe(true);
  });

  it('enforces 5-attempt 15-minute lockout (generic 401 + AuditLog) and suspension/recovery', async () => {
    const prov = await request(app)
      .post('/api/v1/teachers/provision')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        skipAccounts: false,
        teachers: [
          {
            employeeCode: 'FAC-401',
            name: 'Dr. Lock Test',
            departmentId: deptCseId,
            email: 'locktest@hpt.edu',
            accountMode: 'ADMIN_SET',
            password: 'maple tree autumn wind',
          },
        ],
      });
    expect(prov.status).toBe(200);
    const edId = prov.body.educators[0].educatorId;

    // 5 bad login attempts
    for (let i = 0; i < 5; i++) {
      const bad = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'locktest@hpt.edu', password: 'wrong-passphrase-123' });
      expect(bad.status).toBe(401);
      expect(bad.body.detail).toBe('Invalid email or password');
    }

    // 6th attempt EVEN WITH CORRECT PASSWORD returns generic 401 without revealing lockout!
    const blockedValid = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'locktest@hpt.edu', password: 'maple tree autumn wind' });
    expect(blockedValid.status).toBe(401);
    expect(blockedValid.body.detail).toBe('Invalid email or password');

    const lockAudits = await AuditLog.find({ 'diff.outcome': { $in: ['ACCOUNT_LOCKED', 'LOCKED_ATTEMPT'] } })
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(lockAudits.length).toBeGreaterThanOrEqual(2);

    // Admin password reset unlocks account & provides fresh temp credentials
    const resetRes = await request(app)
      .post(`/api/v1/teachers/${edId}/reset-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'GENERATE_TEMP' });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.credential.tempPassword).toBeTruthy();

    const recoveredLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'locktest@hpt.edu', password: resetRes.body.credential.tempPassword });
    expect(recoveredLogin.status).toBe(200);

    // Suspending account revokes refresh tokens & rejects subsequent logins (403)
    const suspRes = await request(app)
      .patch(`/api/v1/teachers/${edId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED' });
    expect(suspRes.status).toBe(200);
    expect(suspRes.body.educator.user.status).toBe('SUSPENDED');

    const activeTokens = await RefreshToken.countDocuments({
      institutionId: instId,
      revokedAt: null,
    }).setOptions({ skipTenantScoping: true });
    expect(activeTokens).toBe(0);

    const suspLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'locktest@hpt.edu', password: resetRes.body.credential.tempPassword });
    expect(suspLogin.status).toBe(403);
  });

  it('enforces TEACHER RBAC (403 on admin/solver/import routes), zero horizontal IDOR on /teacher/me/*, and HOD department boundaries', async () => {
    const prov = await request(app)
      .post('/api/v1/teachers/provision')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        skipAccounts: false,
        teachers: [
          {
            employeeCode: 'FAC-501',
            name: 'Dr. Teacher Alice',
            departmentId: deptCseId,
            email: 'alice@hpt.edu',
            accountMode: 'ADMIN_SET',
            password: 'crimson sunset desert sky',
          },
          {
            employeeCode: 'FAC-502',
            name: 'Prof. Teacher Bob',
            departmentId: deptEceId,
            email: 'bob@hpt.edu',
            accountMode: 'ADMIN_SET',
            password: 'cobalt ocean glacier breeze',
          },
        ],
      });
    expect(prov.status).toBe(200);
    const aliceEd = prov.body.educators.find((e: any) => e.email === 'alice@hpt.edu');
    const bobEd = prov.body.educators.find((e: any) => e.email === 'bob@hpt.edu');

    // HOD of CSE CANNOT reset password or suspend ECE's Prof. Bob (403)
    const hodCrossDept = await request(app)
      .post(`/api/v1/teachers/${bobEd.educatorId}/reset-password`)
      .set('Authorization', `Bearer ${hodCseToken}`)
      .send({ mode: 'GENERATE_TEMP' });
    expect(hodCrossDept.status).toBe(403);

    // Seed published timetable with Alice on Monday Period 0 and Bob on Monday Period 1 + invigilation duties
    await Timetable.create({
      institutionId: instId,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 1,
      publishedAt: new Date(),
      sessions: [
        {
          courseId,
          cohortId,
          educatorId: aliceEd.educatorId,
          venueId,
          day: 1,
          slot: 0,
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          courseId,
          cohortId,
          educatorId: bobEd.educatorId,
          venueId,
          day: 1,
          slot: 1,
          duration: 1,
          sessionType: 'LECTURE',
        },
      ],
    });

    const ay = await AcademicYear.findOne({ institutionId: instId }).setOptions({ skipTenantScoping: true }).lean();
    await ExamTimetable.create({
      institutionId: instId,
      academicYearId: ay!._id,
      name: 'Midterm 2026',
      examType: 'MID_SEM',
      startDateKey: '2026-10-12',
      endDateKey: '2026-10-15',
      startDate: new Date('2026-10-12T00:00:00Z'),
      endDate: new Date('2026-10-15T00:00:00Z'),
      status: 'PUBLISHED',
      entries: [
        {
          dateKey: '2026-10-12',
          startTime: '09:30',
          endTime: '12:30',
          courseCode: 'CS101',
          courseName: 'Programming Fundamentals',
          cohortIds: [cohortId],
          venueIds: [venueId],
          invigilatorIds: [bobEd.educatorId], // Strictly Bob's duty, NOT Alice's!
          examType: 'MID_SEM',
        },
      ],
    });

    const aliceUser = await User.findOne({ email: 'alice@hpt.edu' })
      .setOptions({ skipTenantScoping: true })
      .lean();
    const aliceToken = signAccessToken(
      {
        userId: aliceUser!._id.toString(),
        institutionId: instId,
        role: 'TEACHER',
        departmentId: deptCseId,
        educatorId: aliceEd.educatorId,
        mustChangePassword: false,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // Strict RBAC: TEACHER receives 403 on all admin/coordinator/solver/import/user routes
    expect(
      (await request(app).get('/api/v1/teachers/accounts').set('Authorization', `Bearer ${aliceToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).post('/api/v1/timetables/solve').set('Authorization', `Bearer ${aliceToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/auth/users').set('Authorization', `Bearer ${aliceToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/v1/educators').set('Authorization', `Bearer ${aliceToken}`)).status
    ).toBe(403);
    expect(
      (await request(app).post('/api/v1/calendar/academic-years').set('Authorization', `Bearer ${aliceToken}`).send({})).status
    ).toBe(403);

    // IDOR test: Alice passes ?educatorId=<bobEd.educatorId> -> backend ignores query param & returns ONLY Alice's data!
    const ttRes = await request(app)
      .get(`/api/v1/teacher/me/timetable?educatorId=${bobEd.educatorId}&from=2026-07-06&to=2026-07-12`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(ttRes.status).toBe(200);
    expect(ttRes.body.data.educator.id).toBe(aliceEd.educatorId);
    expect(ttRes.body.data.weeklySessions).toHaveLength(1);
    expect(ttRes.body.data.weeklySessions[0].slot).toBe(0);

    const allProjectedEduIds = new Set(
      ttRes.body.data.projection.days.flatMap((d: any) => d.sessions.map((s: any) => s.educatorId))
    );
    expect(allProjectedEduIds.has(bobEd.educatorId)).toBe(false);

    const summaryRes = await request(app)
      .get(`/api/v1/teacher/me/teaching-summary?educatorId=${bobEd.educatorId}`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.educator.id).toBe(aliceEd.educatorId);
    expect(summaryRes.body.data.invigilationDuties).toHaveLength(0); // Never sees Bob's exam duty!
  });
});
