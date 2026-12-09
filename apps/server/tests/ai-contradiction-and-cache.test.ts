import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import {
  AIConstraintAudit,
  Course,
  CourseOffering,
  Cohort,
  Department,
  Educator,
  Institution,
  Program,
  VenueType,
} from '../src/models/index.js';
import {
  resetAICircuitBreakerForTest,
  validateAndTranslateConstraint,
} from '../src/services/aiConstraintService.js';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_be14';

describe('BE-14: AI Deterministic Contradiction Rejection & Cache Telemetry Mode', () => {
  let instId = '';
  let deptId = '';

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(MONGODB_URI);
    }
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db!.dropDatabase();
    resetAICircuitBreakerForTest();

    const inst = await Institution.create({
      name: 'AI Audit College',
      code: 'AIAC',
      slug: `aiac-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        slotsPerDay: 7,
        dayStart: '09:00',
        slotMinutes: 60,
        breaks: [{ afterSlot: 4, minutes: 30, label: 'Lunch Break' }],
      },
    });
    instId = inst._id.toString();

    const dept = await Department.create({
      institutionId: inst._id,
      code: 'CSE',
      name: 'Computer Science',
    });
    deptId = dept._id.toString();

    const prog = await Program.create({
      institutionId: inst._id,
      departmentId: dept._id,
      code: 'BTECH',
      name: 'B.Tech',
      durationYears: 4,
    });
    const cohort = await Cohort.create({
      institutionId: inst._id,
      departmentId: dept._id,
      programId: prog._id,
      code: 'CSE-1A',
      name: 'CSE 1A',
      section: 'A',
      academicYear: 1,
      headcount: 60,
      semester: 1,
    });
    const course = await Course.create({
      institutionId: inst._id,
      departmentId: dept._id,
      code: 'CS304',
      name: 'Compiler Design',
      type: 'THEORY',
      hoursPerWeek: 4,
    });
    const ed1 = await Educator.create({
      institutionId: inst._id,
      departmentId: dept._id,
      employeeCode: 'FAC-101',
      name: 'Dr. Vikram Kapoor',
      email: 'vikram@aiac.edu',
    });
    await Educator.create({
      institutionId: inst._id,
      departmentId: dept._id,
      employeeCode: 'FAC-102',
      name: 'Prof. Ada Lovelace',
      email: 'ada@aiac.edu',
    });
    const vType = await VenueType.create({
      institutionId: inst._id,
      code: 'LH',
      name: 'Lecture Hall',
      isSpecialized: false,
    });
    await CourseOffering.create({
      institutionId: inst._id,
      courseId: course._id,
      cohortId: cohort._id,
      educatorId: ed1._id,
      requiredVenueTypeId: vType._id,
      sessionsPerWeek: 4,
    });
  });

  it('rejects all contradictory deterministic prompts across breaks, zero-vs-positive quotas, and opposing clauses', async () => {
    const contradictoryPrompts = [
      'Dr. Vikram Kapoor must always teach on Friday and never teach on Friday',
      'Schedule CS304 across break slot 3 for 2 hours continuously',
      'Zero classes per week but require 5 hours weekly for CS304',
      'Both lock period 1 and exclude period 1 for Prof. Ada Lovelace',
      'Dr. Vikram Kapoor unavailable all week yet assign 6 lectures',
      'Keep CS304 in 5 continuous periods across lunch break',
      'CS304 must be morning only and afternoon only on Monday',
      'Daily quota 9 classes within 7 slots per day for CS304',
    ];

    for (const prompt of contradictoryPrompts) {
      const res = await validateAndTranslateConstraint(prompt, instId, deptId, {
        apiKey: '',
        dryRunFeasibility: false,
        persistOnValid: false,
      });
      expect(res.validation.valid, `Expected rejection for: "${prompt}"`).toBe(false);
    }
  });

  it('emits mode=DETERMINISTIC on first translation and mode=CACHE on identical repeat when LLM is disabled', async () => {
    const prompt = 'Dr. Vikram Kapoor Friday Research Day Off';
    const first = await validateAndTranslateConstraint(prompt, instId, deptId, {
      apiKey: '',
      dryRunFeasibility: false,
      persistOnValid: false,
    });
    expect(first.validation.valid).toBe(true);
    expect(first.validation.mode).toBe('DETERMINISTIC');

    const second = await validateAndTranslateConstraint(prompt, instId, deptId, {
      apiKey: '',
      dryRunFeasibility: false,
      persistOnValid: false,
    });
    expect(second.validation.valid).toBe(true);
    expect(second.validation.mode).toBe('CACHE');

    const audits = await AIConstraintAudit.find({}, null, { skipTenantScoping: true })
      .sort({ _id: 1 })
      .lean();
    expect(audits).toHaveLength(2);
    expect(audits[0].mode).toBe('DETERMINISTIC');
    expect(audits[1].mode).toBe('CACHE');
  });
});
