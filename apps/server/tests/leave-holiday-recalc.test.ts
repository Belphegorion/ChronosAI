import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import path from 'node:path';
import os from 'node:os';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  AcademicYear,
  Cohort,
  Course,
  Department,
  Educator,
  Institution,
  LeaveBalance,
  LeaveLedgerEntry,
  LeaveRequest,
  Notification,
  Program,
  SubstitutionAssignment,
  Timetable,
  User,
  Venue,
  VenueType,
} from '../src/models/index.js';
import { reconcileLeaveBalanceLedger } from '../src/services/leavePolicyService.js';
import { hashPassword, signAccessToken } from '../src/utils/crypto.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';

describe('BE-07: Post-Approval Holiday Leave Recalculation & Balance Refund', () => {
  const tmpLeaveDir = path.join(os.tmpdir(), `chronosai-leave-hol-${Date.now()}`);
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5034,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_leave_holiday',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-leave-hol-access-secret-32chars!',
    JWT_REFRESH_SECRET: 'test-leave-hol-refresh-secret-32char',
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

  async function seedFixture() {
    const inst = await Institution.create({
      name: 'Holiday Recalc Institute',
      code: 'HREC',
      slug: 'hrec-inst',
      timezone: 'Asia/Kolkata',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 3, minutes: 30, label: 'Lunch' }],
      },
      workingWeekConfig: {
        workingDays: [1, 2, 3, 4, 5],
        dayOrderMode: false,
        dayOrderCount: 5,
      },
      onboarding: { status: 'complete' },
    });

    return TenantContext.run(inst._id.toString(), async () => {
      const dept = await Department.create({
        institutionId: inst._id,
        name: 'Physics',
        code: 'PHY',
      });

      const ay = await AcademicYear.create({
        institutionId: inst._id,
        name: '2026-2027',
        startDateKey: '2026-07-01',
        endDateKey: '2027-06-30',
        startDate: new Date('2026-07-01T00:00:00Z'),
        endDate: new Date('2027-06-30T00:00:00Z'),
        status: 'ACTIVE',
        minTeachingDays: 180,
      });

      const edTeacher = await Educator.create({
        institutionId: inst._id,
        departmentId: dept._id,
        name: 'Prof. Leave Applicant',
        email: 'applicant@hrec.edu',
        employeeCode: 'HR-1',
        designation: 'Assistant Professor',
        employmentType: 'PERMANENT',
        leaveEligible: true,
        maxHoursPerDay: 6,
        maxHoursPerWeek: 24,
      });

      const edSub = await Educator.create({
        institutionId: inst._id,
        departmentId: dept._id,
        name: 'Prof. Substitute',
        email: 'sub@hrec.edu',
        employeeCode: 'HR-2',
        designation: 'Assistant Professor',
        employmentType: 'PERMANENT',
        leaveEligible: true,
        maxHoursPerDay: 6,
        maxHoursPerWeek: 24,
      });

      const vt = await VenueType.create({
        institutionId: inst._id,
        name: 'Lecture Hall',
        code: 'LH',
      });
      const venue = await Venue.create({
        institutionId: inst._id,
        name: 'LH-101',
        code: 'LH-101',
        building: 'Academic Block A',
        floor: 1,
        capacity: 60,
        venueTypeId: vt._id,
      });
      const prog = await Program.create({
        institutionId: inst._id,
        name: 'B.Sc Physics',
        code: 'BSC-PHY',
        departmentId: dept._id,
        durationYears: 3,
      });
      const cohort = await Cohort.create({
        institutionId: inst._id,
        programId: prog._id,
        departmentId: dept._id,
        name: 'PHY-SEM1',
        code: 'PHY1',
        academicYear: 1,
        semester: 1,
        section: 'A',
        headcount: 45,
      });
      const course = await Course.create({
        institutionId: inst._id,
        departmentId: dept._id,
        name: 'Classical Mechanics',
        code: 'PHY101',
        type: 'THEORY',
        credits: 4,
      });

      // Tuesday (day=2) session at slot 1
      await Timetable.create({
        institutionId: inst._id,
        name: 'Master TT',
        academicYear: '2026-2027',
        term: 'ODD',
        status: 'PUBLISHED',
        version: 1,
        publishedAt: new Date(),
        sessions: [
          {
            courseId: course._id,
            cohortId: cohort._id,
            educatorId: edTeacher._id,
            venueId: venue._id,
            day: 2,
            slot: 1,
            duration: 1,
            sessionType: 'LECTURE',
          },
        ],
      });

      const pw = await hashPassword('HrecPass#1234');
      const teacherUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        educatorId: edTeacher._id,
        email: 'applicant@hrec.edu',
        passwordHash: pw,
        name: 'Prof. Leave Applicant',
        role: 'TEACHER',
        status: 'ACTIVE',
        emailVerified: true,
      });
      const subUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        educatorId: edSub._id,
        email: 'sub@hrec.edu',
        passwordHash: pw,
        name: 'Prof. Substitute',
        role: 'TEACHER',
        status: 'ACTIVE',
        emailVerified: true,
      });
      const hodUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        email: 'hod@hrec.edu',
        passwordHash: pw,
        name: 'HOD HREC',
        role: 'HOD',
        status: 'ACTIVE',
        emailVerified: true,
      });
      const adminUser = await User.create({
        institutionId: inst._id,
        email: 'admin@hrec.edu',
        passwordHash: pw,
        name: 'Admin HREC',
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerified: true,
      });

      return {
        institutionId: inst._id.toString(),
        academicYearId: ay._id.toString(),
        educatorId: edTeacher._id.toString(),
        subEducatorId: edSub._id.toString(),
        teacherUserId: teacherUser._id.toString(),
        subUserId: subUser._id.toString(),
        tokens: {
          teacher: signAccessToken(
            {
              userId: teacherUser._id.toString(),
              institutionId: inst._id.toString(),
              role: 'TEACHER',
              email: teacherUser.email,
              departmentId: dept._id.toString(),
              educatorId: edTeacher._id.toString(),
            },
            testConfig.JWT_ACCESS_SECRET
          ),
          hod: signAccessToken(
            {
              userId: hodUser._id.toString(),
              institutionId: inst._id.toString(),
              role: 'HOD',
              email: hodUser.email,
              departmentId: dept._id.toString(),
            },
            testConfig.JWT_ACCESS_SECRET
          ),
          admin: signAccessToken(
            {
              userId: adminUser._id.toString(),
              institutionId: inst._id.toString(),
              role: 'ADMIN',
              email: adminUser.email,
            },
            testConfig.JWT_ACCESS_SECRET
          ),
        },
      };
    });
  }

  it('recalculates approved leave days, refunds balance via ledger, cancels impacted substitutions, and notifies users when a HOLIDAY is added/deleted', async () => {
    const fix = await seedFixture();

    // Mon Feb 8 .. Wed Feb 10, 2027 (3 working days; Tue Feb 9 has a lecture)
    const subRes = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-02-08',
        toDateKey: '2027-02-10',
        durationMode: 'FULL_DAY',
        reason: 'Outstation conference',
      })
      .expect(201);

    const leaveId = subRes.body.request.id;
    expect(subRes.body.request.countedDays).toBe(3);

    await request(app)
      .post(`/api/v1/leave/approvals/${leaveId}/decide`)
      .set('Authorization', `Bearer ${fix.tokens.hod}`)
      .send({ decision: 'APPROVE' })
      .expect(200);

    // Assign substitute for Tuesday 2027-02-09
    let subAssignId = '';
    await TenantContext.run(fix.institutionId, async () => {
      const subs = await SubstitutionAssignment.find({ leaveRequestId: leaveId }).lean();
      expect(subs).toHaveLength(1);
      expect(subs[0].dateKey).toBe('2027-02-09');
      subAssignId = subs[0]._id.toString();
    });

    await request(app)
      .post('/api/v1/substitutions/assign')
      .set('Authorization', `Bearer ${fix.tokens.hod}`)
      .send({
        assignmentId: subAssignId,
        substituteEducatorId: fix.subEducatorId,
        overrideSoftConstraint: true,
      })
      .expect(200);

    // Admin adds a HOLIDAY on Tue 2027-02-09
    const holRes = await request(app)
      .post('/api/v1/calendar/events')
      .set('Authorization', `Bearer ${fix.tokens.admin}`)
      .send({
        academicYearId: fix.academicYearId,
        title: 'Mid-Term Sudden Holiday',
        type: 'HOLIDAY',
        startDateKey: '2027-02-09',
        endDateKey: '2027-02-09',
        affectsTeaching: true,
        scope: 'INSTITUTE',
      })
      .expect(201);

    const holidayEventId = holRes.body.data._id;

    await TenantContext.run(fix.institutionId, async () => {
      const updatedReq = await LeaveRequest.findById(leaveId).lean();
      expect(updatedReq?.countedDays).toBe(2);

      const bal = await LeaveBalance.findOne({
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        leaveCode: 'CL',
      }).lean();
      expect(bal?.usedDays).toBe(2);

      const subDoc = await SubstitutionAssignment.findById(subAssignId).lean();
      expect(subDoc?.status).toBe('CANCELLED');

      const ledgerEntries = await LeaveLedgerEntry.find({
        leaveRequestId: leaveId,
        entryType: 'HOLIDAY_RECALC_ADJUST',
      }).lean();
      expect(ledgerEntries).toHaveLength(1);
      expect(ledgerEntries[0].deltaUsed).toBe(-1);
      expect(ledgerEntries[0].deltaAvailable).toBe(1);

      const applicantNotifs = await Notification.find({
        recipientUserId: fix.teacherUserId,
        type: 'LEAVE_RECALCULATED',
      }).lean();
      expect(applicantNotifs).toHaveLength(1);

      const subNotifs = await Notification.find({
        recipientUserId: fix.subUserId,
        type: 'SUBSTITUTION_CANCELLED',
      }).lean();
      expect(subNotifs.length).toBeGreaterThanOrEqual(1);
    });

    const recAfterHol = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(recAfterHol.discrepancies).toEqual([]);

    // Now delete the holiday -> countedDays & usedDays restore to 3 cleanly with 0 ledger discrepancies
    await request(app)
      .delete(`/api/v1/calendar/events/${holidayEventId}`)
      .set('Authorization', `Bearer ${fix.tokens.admin}`)
      .expect(200);

    await TenantContext.run(fix.institutionId, async () => {
      const restoredReq = await LeaveRequest.findById(leaveId).lean();
      expect(restoredReq?.countedDays).toBe(3);
      const bal = await LeaveBalance.findOne({
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        leaveCode: 'CL',
      }).lean();
      expect(bal?.usedDays).toBe(3);
    });

    const recAfterDel = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(recAfterDel.discrepancies).toEqual([]);
  });

  it('recalculates single-day approved leave to 0 days on holiday creation and supports clean subsequent cancellation', async () => {
    const fix = await seedFixture();

    const r1 = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-02-15',
        toDateKey: '2027-02-15',
        durationMode: 'FULL_DAY',
        reason: 'Single day personal leave',
      })
      .expect(201);
    const id = r1.body.request.id;

    await request(app)
      .post(`/api/v1/leave/approvals/${id}/decide`)
      .set('Authorization', `Bearer ${fix.tokens.hod}`)
      .send({ decision: 'APPROVE' })
      .expect(200);

    await request(app)
      .post('/api/v1/calendar/events')
      .set('Authorization', `Bearer ${fix.tokens.admin}`)
      .send({
        academicYearId: fix.academicYearId,
        title: 'Public Holiday Feb 15',
        type: 'HOLIDAY',
        startDateKey: '2027-02-15',
        endDateKey: '2027-02-15',
        affectsTeaching: true,
        scope: 'INSTITUTE',
      })
      .expect(201);

    await TenantContext.run(fix.institutionId, async () => {
      const reqDoc = await LeaveRequest.findById(id).lean();
      expect(reqDoc?.countedDays).toBe(0);
      const bal = await LeaveBalance.findOne({
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        leaveCode: 'CL',
      }).lean();
      expect(bal?.usedDays).toBe(0);
    });

    await request(app)
      .post(`/api/v1/leave/me/requests/${id}/cancel`)
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({ reason: 'Holiday declared' })
      .expect(200);

    const rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.discrepancies).toEqual([]);
  });
});
