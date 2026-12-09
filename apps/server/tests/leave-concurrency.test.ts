import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import path from 'node:path';
import os from 'node:os';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  AcademicYear,
  Department,
  Educator,
  Institution,
  LeaveBalance,
  LeaveDayOccupancy,
  LeaveRequest,
  User,
} from '../src/models/index.js';
import { hashPassword, signAccessToken } from '../src/utils/crypto.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';

describe('BE-01 & BE-02: Leave Occupancy Locking & Atomic Approve/Cancel State Transitions', () => {
  const tmpLeaveDir = path.join(os.tmpdir(), `chronosai-leave-conc-${Date.now()}`);
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5032,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_leave_concurrency',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-leave-conc-access-secret-32chars!',
    JWT_REFRESH_SECRET: 'test-leave-conc-refresh-secret-32char',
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

  async function seedConcurrencyFixture() {
    const inst = await Institution.create({
      name: 'Concurrency Test College',
      code: 'CONC',
      slug: 'conc-college',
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
        name: 'Computer Science',
        code: 'CSE',
      });

      await AcademicYear.create({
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
        name: 'Prof. Race Tester',
        email: 'teacher@conc.edu',
        employeeCode: 'CONC-T1',
        designation: 'Assistant Professor',
        employmentType: 'PERMANENT',
        leaveEligible: true,
        maxHoursPerDay: 6,
        maxHoursPerWeek: 24,
      });

      const pw = await hashPassword('ConcPass#1234');

      const teacherUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        educatorId: edTeacher._id,
        email: 'teacher@conc.edu',
        passwordHash: pw,
        name: 'Prof. Race Tester',
        role: 'TEACHER',
        status: 'ACTIVE',
        emailVerified: true,
      });

      const hodUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        email: 'hod@conc.edu',
        passwordHash: pw,
        name: 'Dr. HOD Conc',
        role: 'HOD',
        status: 'ACTIVE',
        emailVerified: true,
      });

      const adminUser = await User.create({
        institutionId: inst._id,
        email: 'admin@conc.edu',
        passwordHash: pw,
        name: 'Admin Conc',
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerified: true,
      });

      return {
        institutionId: inst._id.toString(),
        educatorId: edTeacher._id.toString(),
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

  it('allows strictly 1 of 8 concurrent overlapping FULL_DAY requests without Idempotency-Key and keeps LeaveBalance exact', async () => {
    const fix = await seedConcurrencyFixture();

    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        request(app)
          .post('/api/v1/leave/me/requests')
          .set('Authorization', `Bearer ${fix.tokens.teacher}`)
          .send({
            leaveCode: 'CL',
            fromDateKey: '2027-01-12',
            toDateKey: '2027-01-12',
            durationMode: 'FULL_DAY',
            reason: `Burst overlap attempt #${idx}`,
          })
      )
    );

    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(7);

    await TenantContext.run(fix.institutionId, async () => {
      const activeCount = await LeaveRequest.countDocuments({
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        fromDateKey: '2027-01-12',
        status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] },
      });
      expect(activeCount).toBe(1);

      const bal = await LeaveBalance.findOne({
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        leaveCode: 'CL',
      }).lean();
      expect(bal?.pendingDays).toBe(1);
      expect(bal?.usedDays).toBe(0);
    });
  });

  it('enforces half-day occupancy mutual exclusion while permitting disjoint FIRST_HALF + SECOND_HALF, and releases locks on withdrawal', async () => {
    const fix = await seedConcurrencyFixture();

    const firstBurst = await Promise.all(
      Array.from({ length: 4 }, (_, idx) =>
        request(app)
          .post('/api/v1/leave/me/requests')
          .set('Authorization', `Bearer ${fix.tokens.teacher}`)
          .send({
            leaveCode: 'CL',
            fromDateKey: '2027-01-13',
            toDateKey: '2027-01-13',
            durationMode: 'HALF_DAY',
            halfDaySession: 'FIRST_HALF',
            reason: `First half burst ${idx}`,
          })
      )
    );
    expect(firstBurst.filter((r) => r.status === 201)).toHaveLength(1);
    expect(firstBurst.filter((r) => r.status === 409)).toHaveLength(3);

    const firstHalfId = firstBurst.find((r) => r.status === 201)!.body.request.id;

    // Disjoint SECOND_HALF on same date succeeds
    const secondHalf = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-13',
        toDateKey: '2027-01-13',
        durationMode: 'HALF_DAY',
        halfDaySession: 'SECOND_HALF',
        reason: 'Second half same day',
      });
    expect(secondHalf.status).toBe(201);

    // FULL_DAY on same date is blocked (409)
    const fullOverlap = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-13',
        toDateKey: '2027-01-13',
        durationMode: 'FULL_DAY',
        reason: 'Full day collides with half days',
      });
    expect(fullOverlap.status).toBe(409);

    // Withdraw FIRST_HALF -> lock released -> re-applying FIRST_HALF succeeds
    await request(app)
      .post(`/api/v1/leave/me/requests/${firstHalfId}/cancel`)
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({ reason: 'Changed plan' })
      .expect(200);

    const reapply = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-13',
        toDateKey: '2027-01-13',
        durationMode: 'HALF_DAY',
        halfDaySession: 'FIRST_HALF',
        reason: 'Re-apply after withdrawal',
      });
    expect(reapply.status).toBe(201);
  });

  it('serializes concurrent approve vs cancel and dual-approver races with strictly [200, 409] and zero balance drift', async () => {
    const fix = await seedConcurrencyFixture();
    const dates = ['2027-01-18', '2027-01-19', '2027-01-20', '2027-01-21'];

    for (const dk of dates) {
      const created = await request(app)
        .post('/api/v1/leave/me/requests')
        .set('Authorization', `Bearer ${fix.tokens.teacher}`)
        .send({
          leaveCode: 'CL',
          fromDateKey: dk,
          toDateKey: dk,
          durationMode: 'FULL_DAY',
          reason: `Approve vs cancel race ${dk}`,
        })
        .expect(201);

      const reqId = created.body.request.id;
      const [appRes, canRes] = await Promise.all([
        request(app)
          .post(`/api/v1/leave/approvals/${reqId}/decide`)
          .set('Authorization', `Bearer ${fix.tokens.hod}`)
          .send({ decision: 'APPROVE' }),
        request(app)
          .post(`/api/v1/leave/me/requests/${reqId}/cancel`)
          .set('Authorization', `Bearer ${fix.tokens.teacher}`)
          .send({ reason: 'Cancel race' }),
      ]);

      const pair = [appRes.status, canRes.status].sort((a, b) => a - b);
      expect(pair).toEqual([200, 409]);
    }

    // Dual concurrent approvers on a single pending request
    const dualCreated = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-22',
        toDateKey: '2027-01-22',
        durationMode: 'FULL_DAY',
        reason: 'Dual approver race',
      })
      .expect(201);

    const dualId = dualCreated.body.request.id;
    const [hodRes, adminRes] = await Promise.all([
      request(app)
        .post(`/api/v1/leave/approvals/${dualId}/decide`)
        .set('Authorization', `Bearer ${fix.tokens.hod}`)
        .send({ decision: 'APPROVE' }),
      request(app)
        .post(`/api/v1/leave/approvals/${dualId}/decide`)
        .set('Authorization', `Bearer ${fix.tokens.admin}`)
        .send({ decision: 'APPROVE' }),
    ]);
    expect([hodRes.status, adminRes.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // Verify zero balance drift between LeaveBalance and LeaveRequest rows + LeaveDayOccupancy consistency
    await TenantContext.run(fix.institutionId, async () => {
      const edId = new mongoose.Types.ObjectId(fix.educatorId);
      const reqs = await LeaveRequest.find({ educatorId: edId, leaveCode: 'CL' }).lean();
      const expectedPending = reqs
        .filter((r) => r.status.startsWith('PENDING'))
        .reduce((acc, r) => acc + r.countedDays, 0);
      const expectedUsed = reqs
        .filter((r) => r.status === 'APPROVED')
        .reduce((acc, r) => acc + r.countedDays, 0);

      const bal = await LeaveBalance.findOne({ educatorId: edId, leaveCode: 'CL' }).lean();
      expect(bal?.pendingDays).toBe(expectedPending);
      expect(bal?.usedDays).toBe(expectedUsed);

      const activeIds = new Set(
        reqs
          .filter((r) => ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'].includes(r.status))
          .map((r) => r._id.toString())
      );
      const occupancies = await LeaveDayOccupancy.find({ educatorId: edId }).lean();
      for (const occ of occupancies) {
        expect(activeIds.has(occ.leaveRequestId.toString())).toBe(true);
      }
    });
  });

  it('prevents HALF_DAY vs overlapping PERIOD_WISE double-booking sequentially and concurrently while allowing disjoint halves', async () => {
    const fix = await seedConcurrencyFixture();

    // Concurrent race between CL FIRST_HALF (slots 0..2) and DL PERIOD_WISE period 0 on 2027-01-25
    const [halfRes, periodOverlapRes] = await Promise.all([
      request(app)
        .post('/api/v1/leave/me/requests')
        .set('Authorization', `Bearer ${fix.tokens.teacher}`)
        .send({
          leaveCode: 'CL',
          fromDateKey: '2027-01-25',
          toDateKey: '2027-01-25',
          durationMode: 'HALF_DAY',
          halfDaySession: 'FIRST_HALF',
          reason: 'Morning half-day leave',
        }),
      request(app)
        .post('/api/v1/leave/me/requests')
        .set('Authorization', `Bearer ${fix.tokens.teacher}`)
        .send({
          leaveCode: 'CL',
          fromDateKey: '2027-01-25',
          toDateKey: '2027-01-25',
          durationMode: 'PERIOD_WISE',
          periodSelections: [{ dateKey: '2027-01-25', periods: [0] }],
          reason: 'Overlapping period 0',
        }),
    ]);

    // Note: CL has allowPeriodWise=false, so test with DL (allowHalfDay=true, allowPeriodWise=true, requiresDocument=false in custom policy)
    expect([halfRes.status, periodOverlapRes.status].filter((s) => s === 201).length).toBeLessThanOrEqual(1);

    // Enable allowPeriodWise on CL temporarily to test true concurrent HALF_DAY vs PERIOD_WISE mutual exclusion
    await TenantContext.run(fix.institutionId, async () => {
      const { LeavePolicyConfig } = await import('../src/models/index.js');
      await LeavePolicyConfig.updateOne(
        { institutionId: new mongoose.Types.ObjectId(fix.institutionId), code: 'CL' },
        { $set: { allowPeriodWise: true } }
      );
    });

    const [c1, c2] = await Promise.all([
      request(app)
        .post('/api/v1/leave/me/requests')
        .set('Authorization', `Bearer ${fix.tokens.teacher}`)
        .send({
          leaveCode: 'CL',
          fromDateKey: '2027-01-26',
          toDateKey: '2027-01-26',
          durationMode: 'HALF_DAY',
          halfDaySession: 'FIRST_HALF',
          reason: 'Concurrent first half',
        }),
      request(app)
        .post('/api/v1/leave/me/requests')
        .set('Authorization', `Bearer ${fix.tokens.teacher}`)
        .send({
          leaveCode: 'CL',
          fromDateKey: '2027-01-26',
          toDateKey: '2027-01-26',
          durationMode: 'PERIOD_WISE',
          periodSelections: [{ dateKey: '2027-01-26', periods: [1] }],
          reason: 'Concurrent overlapping period 1',
        }),
    ]);

    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([201, 409]);

    // Sequential check: if FIRST_HALF won, PERIOD_WISE on afternoon slot (slot 4) is disjoint & allowed; slot 0 is rejected (409)
    const seqBase = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-27',
        toDateKey: '2027-01-27',
        durationMode: 'HALF_DAY',
        halfDaySession: 'FIRST_HALF',
        reason: 'Morning half',
      });
    expect(seqBase.status).toBe(201);

    const seqOverlap = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-27',
        toDateKey: '2027-01-27',
        durationMode: 'PERIOD_WISE',
        periodSelections: [{ dateKey: '2027-01-27', periods: [0] }],
        reason: 'Overlaps morning half',
      });
    expect(seqOverlap.status).toBe(409);

    const seqDisjoint = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-01-27',
        toDateKey: '2027-01-27',
        durationMode: 'PERIOD_WISE',
        periodSelections: [{ dateKey: '2027-01-27', periods: [4] }],
        reason: 'Disjoint afternoon period',
      });
    expect(seqDisjoint.status).toBe(201);
  });
});
