import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { migration0004 } from '../src/db/migrations/0004_calendar_and_working_week.js';
import { migration0005 } from '../src/db/migrations/0005_educator_optional_email_and_imports.js';
import {
  Institution,
  User,
  Department,
  Educator,
  AcademicYear,
  Term,
  Timetable,
} from '../src/models/index.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';
import { buildSolveRequest } from '../src/solver/solveRequestBuilder.js';
import { runFeasibilityCheck } from '../src/utils/feasibilityEngine.js';

describe('Migrations 0004 & 0005 + Optional Educator Email & Half-Day Bounds', () => {
  const mongoUri =
    process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_migrations_0405';

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  it('runs migration0004 and migration0005 up & down cleanly and preserves partial unique email index', async () => {
    const db = mongoose.connection.db!;

    // Seed legacy institution without workingWeekConfig and legacy strict educator email index
    const instId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    await db.collection('institutions').insertOne({
      _id: instId,
      name: 'Legacy College',
      code: 'LEGC',
      slug: 'legacy-college',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '09:30',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 4, minutes: 35, label: 'Lunch' }],
      },
    });
    await db.collection('users').insertOne({
      institutionId: instId,
      email: 'admin@legacy.edu',
      passwordHash: 'hash',
      name: 'Legacy Admin',
      role: 'ADMIN',
    });
    await Educator.init();
    await db.collection('educators').dropIndex('institutionId_1_email_1').catch(() => undefined);
    await db.collection('educators').createIndex({ institutionId: 1, email: 1 }, { unique: true });
    await db.collection('timetables').insertOne({
      institutionId: instId,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 1,
      sessions: [],
    });

    await migration0004.up(db);
    await migration0005.up(db);

    const updatedInst = await Institution.findById(instId);
    expect(updatedInst?.workingWeekConfig?.workingDays).toEqual([1, 2, 3, 4, 5, 6]);

    await TenantContext.run(instId.toString(), async () => {
      const years = await AcademicYear.find({});
      const terms = await Term.find({});
      expect(years).toHaveLength(1);
      expect(years[0].status).toBe('ACTIVE');
      expect(terms).toHaveLength(1);

      // Multiple educators WITHOUT emails are allowed under the partial unique index
      const e1 = await Educator.create({
        institutionId: instId,
        employeeCode: 'FAC-1',
        name: 'Prof One',
        departmentId: deptId,
      });
      const e2 = await Educator.create({
        institutionId: instId,
        employeeCode: 'FAC-2',
        name: 'Prof Two',
        departmentId: deptId,
      });
      expect(e1.email).toBeUndefined();
      expect(e2.email).toBeUndefined();

      // Duplicate non-empty emails within tenant are still rejected
      await Educator.create({
        institutionId: instId,
        employeeCode: 'FAC-3',
        name: 'Prof Three',
        email: 'dup@legacy.edu',
        departmentId: deptId,
      });
      await expect(
        Educator.create({
          institutionId: instId,
          employeeCode: 'FAC-4',
          name: 'Prof Four',
          email: 'dup@legacy.edu',
          departmentId: deptId,
        })
      ).rejects.toThrow();

      const tt = await Timetable.findOne({});
      expect(tt?.origin).toBe('SOLVER');

      const user = await User.findOne({ email: 'admin@legacy.edu' });
      expect(user?.status).toBe('ACTIVE');
      expect(user?.mustChangePassword).toBe(false);
    });

    // Roll back cleanly
    await migration0005.down(db);
    await migration0004.down(db);

    const revertedInst = await db.collection('institutions').findOne({ _id: instId });
    expect(revertedInst?.workingWeekConfig).toBeUndefined();
    expect(await db.collection('academicyears').countDocuments({})).toBe(0);
    expect(await db.collection('terms').countDocuments({})).toBe(0);
  });

  it('excludes afternoon slots of configured half-days from solver payload and feasibility supply', async () => {
    const inst = await Institution.create({
      name: 'Half Day Institute',
      code: 'HDI',
      slug: 'hdi',
      timeConfig: {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 4, minutes: 30, label: 'Lunch' }],
      },
      workingWeekConfig: {
        workingDays: [1, 2, 3, 4, 5, 6],
        daySchedules: [
          { day: 1, mode: 'FULL_DAY' },
          { day: 2, mode: 'FULL_DAY' },
          { day: 3, mode: 'FULL_DAY' },
          { day: 4, mode: 'FULL_DAY' },
          { day: 5, mode: 'FULL_DAY' },
          { day: 6, mode: 'HALF_DAY', maxSlotCount: 4 },
          { day: 7, mode: 'HOLIDAY' },
        ],
        halfDays: [{ day: 6, maxSlotCount: 4, label: 'Saturday Half-Day' }],
        alternatingWeeks: {
          enabled: true,
          affectedDay: 6,
          pattern: 'SECOND_FOURTH_OFF',
          offWeeksOfMonth: [2, 4],
          affectedDayMode: 'HALF_DAY',
          halfDayMaxSlots: 4,
        },
        dayOrderMode: false,
        dayOrderCount: 6,
        regulatoryPreset: 'UGC_AICTE_INDIA',
        halfDayTeachingWeight: 1.0,
      },
    });

    await TenantContext.run(inst._id.toString(), async () => {
      const dept = await Department.create({
        institutionId: inst._id,
        name: 'CSE',
        code: 'CSE',
      });
      await Educator.create({
        institutionId: inst._id,
        employeeCode: 'E1',
        name: 'Prof Halfday',
        departmentId: dept._id,
      });

      const payload = await buildSolveRequest(inst._id.toString());
      expect(payload.educators[0].unavailableSlots).toEqual(
        expect.arrayContaining([
          { day: 6, slot: 4 },
          { day: 6, slot: 5 },
        ])
      );

      // 5 full days * 6 + 1 half day * 4 = 34 usable weekly slots
      const feas = await runFeasibilityCheck(inst._id.toString());
      expect(feas.feasible).toBe(true);
    });
  });
});
