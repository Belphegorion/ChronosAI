import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  Institution,
  User,
  Department,
  Program,
  Educator,
  Course,
  CourseOffering,
  DynamicHODRule,
  Cohort,
  VenueType,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

describe('AI-Assisted HOD Dynamic Constraint Pipeline (/api/academic/rules/ai-assist)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5009,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_ai_constraint',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-ai-constraint-secret-32-chars-min!',
    JWT_REFRESH_SECRET: 'test-ai-constraint-refresh-secret-32!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institution: any;
  let adminUser: any;
  let adminToken: string;
  let dept: any;
  let educatorVikram: any;
  let courseCS304: any;
  let offeringCS304: any;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await clearDatabase();
    await mongoose.connection.close();
  });

  async function clearDatabase() {
    await Institution.deleteMany({});
    await User.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Department.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Program.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Educator.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Course.deleteMany({}).setOptions({ skipTenantScoping: true });
    await CourseOffering.deleteMany({}).setOptions({ skipTenantScoping: true });
    await DynamicHODRule.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Cohort.deleteMany({}).setOptions({ skipTenantScoping: true });
    await VenueType.deleteMany({}).setOptions({ skipTenantScoping: true });
  }

  beforeEach(async () => {
    await clearDatabase();

    institution = await Institution.create({
      name: 'Chronos Institute of Technology',
      code: 'CIT',
      slug: 'cit',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5], // Monday - Friday
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [
          { afterSlot: 4, minutes: 60, label: 'Lunch Recess' },
        ],
      },
    });

    adminUser = await User.create({
      name: 'Dean Academic',
      email: 'dean@cit.edu',
      passwordHash: 'dummyhash',
      role: 'ADMIN',
      institutionId: institution._id,
      emailVerified: true,
    });

    adminToken = signAccessToken(
      {
        userId: adminUser._id.toString(),
        email: adminUser.email,
        role: adminUser.role,
        institutionId: institution._id.toString(),
      },
      testConfig.JWT_ACCESS_SECRET
    );

    dept = await Department.create({
      institutionId: institution._id,
      name: 'Computer Science and Engineering',
      code: 'CSE',
    });

    const prog = await Program.create({
      institutionId: institution._id,
      departmentId: dept._id,
      name: 'Bachelor of Technology in CSE',
      code: 'BTECH-CSE',
    });

    educatorVikram = await Educator.create({
      institutionId: institution._id,
      departmentId: dept._id,
      name: 'Dr. Vikram Kapoor',
      email: 'vikram@cit.edu',
      code: 'VK',
      employeeCode: 'FAC-001',
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
    });

    courseCS304 = await Course.create({
      institutionId: institution._id,
      departmentId: dept._id,
      code: 'CS304',
      name: 'Compiler Design',
      type: 'THEORY',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
    });

    const cohort = await Cohort.create({
      institutionId: institution._id,
      programId: prog._id,
      departmentId: dept._id,
      code: 'CSE-3A',
      name: 'Computer Science Section A',
      academicYear: 3,
      semester: 5,
      section: 'A',
      headcount: 60,
    });

    const vt = await VenueType.create({
      institutionId: institution._id,
      name: 'Classroom',
      code: 'CLR',
    });

    offeringCS304 = await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseCS304._id,
      cohortId: cohort._id,
      educatorId: educatorVikram._id,
      sessionsPerWeek: 3,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vt._id,
    });
  });

  it('validates and persists a valid educator blackout constraint', async () => {
    const res = await request(app)
      .post('/api/academic/rules/ai-assist')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'Dr. Vikram Kapoor Friday Research Day Off' });

    expect(res.status).toBe(201);
    expect(res.body.validation.valid).toBe(true);
    expect(res.body.validation.inferredType).toBe('TEMPORAL_BLACKOUT');
    expect(res.body.validation.targetDay).toBe(5);
    expect(res.body.rule).toBeDefined();
    expect(res.body.rule.ruleType).toBe('TEMPORAL_BLACKOUT');
    expect(res.body.rule.targetDay).toBe(5);

    // Verify stored in MongoDB
    const stored = await DynamicHODRule.findById(res.body.rule._id).setOptions({ skipTenantScoping: true });
    expect(stored).toBeDefined();
    expect(stored?.active).toBe(true);
  });

  it('rejects constraint requesting days outside operating academic days', async () => {
    const res = await request(app)
      .post('/api/academic/rules/ai-assist')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'Hold CS304 lecture on Sunday morning' });

    expect(res.status).toBe(422);
    expect(res.body.validation.valid).toBe(false);
    expect(res.body.validation.reason).toMatch(/operating day|Sunday/i);
    expect(res.body.validation.suggestedFix).toBeDefined();
    expect(res.body.rule).toBeUndefined();
  });

  it('rejects completely ambiguous or non-scheduling prompts', async () => {
    const res = await request(app)
      .post('/api/academic/rules/ai-assist')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'please optimize and make everything look good' });

    expect(res.status).toBe(422);
    expect(res.body.validation.valid).toBe(false);
    expect(res.body.validation.reason).toMatch(/ambiguous|cannot be identified|educator nor course/i);
  });

  it('detects and rejects conflicting rules that contradict active blackout constraints', async () => {
    // First, establish an active blackout for Dr. Vikram on Monday
    await DynamicHODRule.create({
      institutionId: institution._id,
      departmentId: dept._id,
      name: 'Dr. Vikram Monday Off',
      ruleType: 'TEMPORAL_BLACKOUT',
      educatorId: educatorVikram._id,
      targetDay: 1,
      active: true,
      isHard: true,
      weight: 100,
    });

    // Attempt to require CS304 taught by Dr. Vikram specifically on Monday
    const res = await request(app)
      .post('/api/academic/rules/ai-assist')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'Schedule Dr. Vikram CS304 lecture on Monday period 2' });

    expect(res.status).toBe(409);
    expect(res.body.validation.valid).toBe(false);
    expect(res.body.validation.reason).toMatch(/conflicts with existing active rule/i);
    expect(res.body.rule).toBeUndefined();
  });

  it('rejects multi-slot lab block that straddles scheduled lunch break recess', async () => {
    // Lunch recess is after period 4. A 2-hour session starting at period 4 would run through periods 4 and 5 (crossing lunch)
    const res = await request(app)
      .post('/api/academic/rules/ai-assist')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'Contiguous 2-hour CS304 block starting at slot 4 on Tuesday' });

    expect(res.status).toBe(422);
    expect(res.body.validation.valid).toBe(false);
    expect(res.body.validation.reason).toMatch(/break recess|crosses|straddle/i);
  });
});
