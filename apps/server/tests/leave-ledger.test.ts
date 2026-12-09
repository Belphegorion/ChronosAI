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
  LeaveLedgerEntry,
  LeavePolicyConfig,
  User,
} from '../src/models/index.js';
import { migration0007 } from '../src/db/migrations/0007_leave_occupancy_and_ledger.js';
import { reconcileLeaveBalanceLedger } from '../src/services/leavePolicyService.js';
import { hashPassword, signAccessToken } from '../src/utils/crypto.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';

describe('BE-03: Immutable LeaveLedgerEntry & Zero-Discrepancy Reconciliation', () => {
  const tmpLeaveDir = path.join(os.tmpdir(), `chronosai-leave-ledger-${Date.now()}`);
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5033,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_leave_ledger',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-leave-ledger-access-secret-32ch!',
    JWT_REFRESH_SECRET: 'test-leave-ledger-refresh-secret-32c',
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
      name: 'Ledger Test Institute',
      code: 'LEDGER',
      slug: 'ledger-inst',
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
        name: 'Mathematics',
        code: 'MATH',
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

      const educator = await Educator.create({
        institutionId: inst._id,
        departmentId: dept._id,
        name: 'Prof. Ledger Check',
        email: 'teacher@ledger.edu',
        employeeCode: 'LED-1',
        designation: 'Professor',
        employmentType: 'PERMANENT',
        leaveEligible: true,
        maxHoursPerDay: 6,
        maxHoursPerWeek: 24,
      });

      const pw = await hashPassword('LedgerPass#1234');
      const teacherUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        educatorId: educator._id,
        email: 'teacher@ledger.edu',
        passwordHash: pw,
        name: 'Prof. Ledger Check',
        role: 'TEACHER',
        status: 'ACTIVE',
        emailVerified: true,
      });

      const hodUser = await User.create({
        institutionId: inst._id,
        departmentId: dept._id,
        email: 'hod@ledger.edu',
        passwordHash: pw,
        name: 'HOD Ledger',
        role: 'HOD',
        status: 'ACTIVE',
        emailVerified: true,
      });

      const adminUser = await User.create({
        institutionId: inst._id,
        email: 'admin@ledger.edu',
        passwordHash: pw,
        name: 'Admin Ledger',
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerified: true,
      });

      return {
        institutionId: inst._id.toString(),
        academicYearId: ay._id.toString(),
        educatorId: educator._id.toString(),
        tokens: {
          teacher: signAccessToken(
            {
              userId: teacherUser._id.toString(),
              institutionId: inst._id.toString(),
              role: 'TEACHER',
              email: teacherUser.email,
              departmentId: dept._id.toString(),
              educatorId: educator._id.toString(),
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

  it('records immutable ledger entries across submit/reject/approve/cancel/adjust and reconciles with zero discrepancies', async () => {
    const fix = await seedFixture();

    // 1. Initial balances -> OPENING ledger entries
    await request(app)
      .get('/api/v1/leave/me/balances')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .expect(200);

    let rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.checkedCount).toBeGreaterThan(0);
    expect(rec.discrepancies).toEqual([]);

    // 2. Submit and Reject -> RESERVE + RELEASE
    const r1 = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-02-01',
        toDateKey: '2027-02-01',
        durationMode: 'FULL_DAY',
        reason: 'Personal errand',
      })
      .expect(201);

    rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.discrepancies).toEqual([]);

    await request(app)
      .post(`/api/v1/leave/approvals/${r1.body.request.id}/decide`)
      .set('Authorization', `Bearer ${fix.tokens.hod}`)
      .send({ decision: 'REJECT', remarks: 'Peak lab day' })
      .expect(200);

    rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.discrepancies).toEqual([]);

    // 3. Submit, Approve, and Cancel -> RESERVE + COMMIT + REFUND
    const r2 = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-02-02',
        toDateKey: '2027-02-03',
        durationMode: 'FULL_DAY',
        reason: 'Family event',
      })
      .expect(201);

    await request(app)
      .post(`/api/v1/leave/approvals/${r2.body.request.id}/decide`)
      .set('Authorization', `Bearer ${fix.tokens.hod}`)
      .send({ decision: 'APPROVE' })
      .expect(200);

    rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.discrepancies).toEqual([]);

    await request(app)
      .post(`/api/v1/leave/me/requests/${r2.body.request.id}/cancel`)
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({ reason: 'Event postponed' })
      .expect(200);

    rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.discrepancies).toEqual([]);

    // 4. Admin balance adjustment -> ADJUSTMENT
    await request(app)
      .patch(`/api/v1/leave/balances/${fix.educatorId}`)
      .set('Authorization', `Bearer ${fix.tokens.admin}`)
      .send({
        academicYearId: fix.academicYearId,
        leaveCode: 'CL',
        adjustmentDelta: 2,
        reason: 'Compensatory credit for weekend accreditation duty',
      })
      .expect(200);

    rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.discrepancies).toEqual([]);

    // 5. Verify ledger entry sequence & append-only immutability
    await TenantContext.run(fix.institutionId, async () => {
      const entries = await LeaveLedgerEntry.find({
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        leaveCode: 'CL',
      })
        .sort({ createdAt: 1 })
        .exec();

      expect(entries.map((e) => e.entryType)).toEqual([
        'OPENING',
        'RESERVE',
        'RELEASE',
        'RESERVE',
        'COMMIT',
        'REFUND',
        'ADJUSTMENT',
      ]);

      const first = entries[0];
      first.reason = 'Tampered reason';
      await expect(first.save()).rejects.toThrow(/append-only/i);
      await expect(
        LeaveLedgerEntry.updateOne({ _id: first._id }, { $set: { deltaOpening: 999 } })
      ).rejects.toThrow(/append-only/i);
    });
  });

  it('backfills pre-existing LeaveBalance rows cleanly in migration0007 and rolls back on down', async () => {
    const fix = await seedFixture();

    await TenantContext.run(fix.institutionId, async () => {
      const pol = await LeavePolicyConfig.create({
        institutionId: new mongoose.Types.ObjectId(fix.institutionId),
        code: 'CL',
        name: 'Casual Leave',
        category: 'CASUAL',
        annualQuotaDays: 8,
      });

      await LeaveBalance.create({
        institutionId: new mongoose.Types.ObjectId(fix.institutionId),
        academicYearId: new mongoose.Types.ObjectId(fix.academicYearId),
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        policyId: pol._id,
        leaveCode: 'CL',
        openingDays: 8,
        accruedDays: 0,
        adjustmentDays: 1,
        pendingDays: 1,
        usedDays: 2,
        version: 1,
      });
    });

    const db = mongoose.connection.db!;
    await migration0007.up(db);

    const rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.checkedCount).toBe(1);
    expect(rec.discrepancies).toEqual([]);

    await migration0007.down(db);
    const remainingBackfill = await db
      .collection('leaveledgerentries')
      .countDocuments({ _migrated0007: true });
    expect(remainingBackfill).toBe(0);
  });

  it('updates dayBreakdown/toDateKey on partial cancellation and prevents double-refund on repeat cancel', async () => {
    const fix = await seedFixture();

    const submitRes = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2027-02-08',
        toDateKey: '2027-02-10',
        durationMode: 'FULL_DAY',
        reason: 'Three-day conference trip',
      })
      .expect(201);

    const reqId = submitRes.body.request.id;
    await request(app)
      .post(`/api/v1/leave/approvals/${reqId}/decide`)
      .set('Authorization', `Bearer ${fix.tokens.hod}`)
      .send({ decision: 'APPROVE' })
      .expect(200);

    // Partial cancel from 2027-02-09 onward -> refunds 2 days, keeps 1 day (2027-02-08)
    const partialCancel1 = await request(app)
      .post(`/api/v1/leave/me/requests/${reqId}/cancel`)
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({ returnDateKey: '2027-02-09', reason: 'Returning early' })
      .expect(200);

    expect(partialCancel1.body.request.status).toBe('APPROVED');
    expect(partialCancel1.body.request.countedDays).toBe(1);
    expect(partialCancel1.body.request.toDateKey).toBe('2027-02-08');

    // Repeating partial cancel for the already-cancelled suffix must fail with 409 and NOT refund again
    const partialCancel2 = await request(app)
      .post(`/api/v1/leave/me/requests/${reqId}/cancel`)
      .set('Authorization', `Bearer ${fix.tokens.teacher}`)
      .send({ returnDateKey: '2027-02-09', reason: 'Duplicate cancel' });
    expect(partialCancel2.status).toBe(409);

    await TenantContext.run(fix.institutionId, async () => {
      const bal = await LeaveBalance.findOne({
        educatorId: new mongoose.Types.ObjectId(fix.educatorId),
        leaveCode: 'CL',
      }).lean();
      expect(bal?.usedDays).toBe(1);
      expect(bal?.pendingDays).toBe(0);
    });

    const rec = await reconcileLeaveBalanceLedger(fix.institutionId, fix.educatorId);
    expect(rec.discrepancies).toEqual([]);
  });
});
