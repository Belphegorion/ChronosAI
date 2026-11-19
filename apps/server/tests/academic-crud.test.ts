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
  Cohort,
  StudentGroup,
  VenueType,
  Venue,
  Educator,
  Course,
  ElectiveBasket,
  CourseOffering,
  DynamicHODRule,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

describe('Academic CRUD & Tenant Isolation (/api/*)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5003,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_academic',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-academic-secret-at-least-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-academic-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institutionA: any;
  let institutionB: any;
  let adminA: any;
  let adminB: any;
  let viewerA: any;

  let tokenA: string;
  let tokenB: string;
  let tokenViewerA: string;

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

    // Create Tenant A
    institutionA = await Institution.create({
      name: 'Alpha Institute of Technology',
      code: 'AIT',
      slug: 'ait',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
    });

    // Create Tenant B
    institutionB = await Institution.create({
      name: 'Beta University',
      code: 'BU',
      slug: 'bu',
      timeConfig: {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '08:30',
        slotMinutes: 60,
        slotsPerDay: 8,
        breaks: [{ afterSlot: 4, minutes: 45, label: 'Midday Break' }],
      },
    });

    adminA = await User.create({
      institutionId: institutionA._id,
      email: 'admin@ait.edu',
      passwordHash: 'dummy',
      name: 'Admin Alpha',
      role: 'ADMIN',
    });

    adminB = await User.create({
      institutionId: institutionB._id,
      email: 'admin@bu.edu',
      passwordHash: 'dummy',
      name: 'Admin Beta',
      role: 'ADMIN',
    });

    viewerA = await User.create({
      institutionId: institutionA._id,
      email: 'viewer@ait.edu',
      passwordHash: 'dummy',
      name: 'Viewer Alpha',
      role: 'VIEWER',
    });

    tokenA = signAccessToken(
      {
        userId: adminA._id.toString(),
        institutionId: institutionA._id.toString(),
        role: adminA.role,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    tokenB = signAccessToken(
      {
        userId: adminB._id.toString(),
        institutionId: institutionB._id.toString(),
        role: adminB.role,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    tokenViewerA = signAccessToken(
      {
        userId: viewerA._id.toString(),
        institutionId: institutionA._id.toString(),
        role: viewerA.role,
      },
      testConfig.JWT_ACCESS_SECRET
    );
  });

  async function clearDatabase() {
    await Institution.deleteMany({});
    await User.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Department.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Program.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Cohort.deleteMany({}).setOptions({ skipTenantScoping: true });
    await StudentGroup.deleteMany({}).setOptions({ skipTenantScoping: true });
    await VenueType.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Venue.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Educator.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Course.deleteMany({}).setOptions({ skipTenantScoping: true });
    await ElectiveBasket.deleteMany({}).setOptions({ skipTenantScoping: true });
    await CourseOffering.deleteMany({}).setOptions({ skipTenantScoping: true });
    await DynamicHODRule.deleteMany({}).setOptions({ skipTenantScoping: true });
  }

  describe('Department CRUD & Isolation', () => {
    it('creates, lists, updates, and deletes department in Tenant A', async () => {
      const createRes = await request(app)
        .post('/api/departments')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Computer Science', code: 'CSE', hodName: 'Dr. Turing' });

      expect(createRes.status).toBe(201);
      expect(createRes.body.code).toBe('CSE');
      const deptId = createRes.body._id;

      // List departments in Tenant A
      const listA = await request(app)
        .get('/api/departments')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(listA.status).toBe(200);
      expect(listA.body).toHaveLength(1);
      expect(listA.body[0].code).toBe('CSE');

      // Tenant B list should be empty (Cross-tenant isolation)
      const listB = await request(app)
        .get('/api/departments')
        .set('Authorization', `Bearer ${tokenB}`);
      expect(listB.status).toBe(200);
      expect(listB.body).toHaveLength(0);

      // Tenant B cannot fetch Tenant A's department
      const getB = await request(app)
        .get(`/api/departments/${deptId}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(getB.status).toBe(404);

      // Update in Tenant A
      const updateRes = await request(app)
        .put(`/api/departments/${deptId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ hodName: 'Dr. Alan Turing' });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.hodName).toBe('Dr. Alan Turing');

      // Delete in Tenant A
      const deleteRes = await request(app)
        .delete(`/api/departments/${deptId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(deleteRes.status).toBe(200);
    });

    it('rejects duplicate department code within same tenant but allows same code across tenants', async () => {
      await request(app)
        .post('/api/departments')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Computer Science', code: 'CSE' });

      // Duplicate in Tenant A -> 409
      const dupRes = await request(app)
        .post('/api/departments')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Computer Systems', code: 'CSE' });
      expect(dupRes.status).toBe(409);

      // Same code in Tenant B -> 201 OK
      const tenantBRes = await request(app)
        .post('/api/departments')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ name: 'Computer Science Beta', code: 'CSE' });
      expect(tenantBRes.status).toBe(201);
    });

    it('enforces RBAC: VIEWER cannot create or mutate', async () => {
      const res = await request(app)
        .post('/api/departments')
        .set('Authorization', `Bearer ${tokenViewerA}`)
        .send({ name: 'Unauthorized Dept', code: 'UNAUTH' });
      expect(res.status).toBe(403);
    });
  });

  describe('Programs & Bulk Cohort Generator', () => {
    it('creates program and bulk generates cohorts across sections A-D', async () => {
      const deptRes = await request(app)
        .post('/api/departments')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Computer Science', code: 'CSE' });
      const deptId = deptRes.body._id;

      const progRes = await request(app)
        .post('/api/programs')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ departmentId: deptId, name: 'B.Tech CSE', code: 'B.TECH-CSE', durationYears: 4 });
      expect(progRes.status).toBe(201);
      const progId = progRes.body._id;

      // Bulk generate cohorts
      const bulkRes = await request(app)
        .post('/api/cohorts/bulk-generate')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          departmentId: deptId,
          programId: progId,
          academicYear: 3,
          semester: 5,
          sections: ['A', 'B', 'C', 'D'],
          headcount: 64,
        });

      expect(bulkRes.status).toBe(201);
      expect(bulkRes.body.count).toBe(4);
      expect(bulkRes.body.created.map((c: any) => c.code)).toEqual([
        'CSE-3A',
        'CSE-3B',
        'CSE-3C',
        'CSE-3D',
      ]);

      // Verify list endpoint
      const cohortsList = await request(app)
        .get('/api/cohorts')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(cohortsList.body).toHaveLength(4);
    });
  });

  describe('Venues, Educators & Time Configuration Validation', () => {
    it('validates venue unavailableSlots against timeConfig', async () => {
      const vtRes = await request(app)
        .post('/api/venue-types')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ code: 'LECTURE_HALL', name: 'Lecture Hall', isSpecialized: false });
      const venueTypeId = vtRes.body._id;

      // Valid venue creation
      const validVenue = await request(app)
        .post('/api/venues')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          code: 'LH-101',
          name: 'Turing Hall',
          building: 'Aryabhata',
          floor: 1,
          capacity: 80,
          venueTypeId,
          unavailableSlots: [{ day: 1, slot: 2 }],
        });
      expect(validVenue.status).toBe(201);

      // Invalid slot day (Day 7 is Sunday, not in [1,2,3,4,5]) -> 422
      const invalidDayVenue = await request(app)
        .post('/api/venues')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          code: 'LH-102',
          name: 'Lovelace Hall',
          building: 'Aryabhata',
          floor: 1,
          capacity: 80,
          venueTypeId,
          unavailableSlots: [{ day: 7, slot: 2 }],
        });
      expect(invalidDayVenue.status).toBe(422);

      // Invalid slot index (Slot 8 exceeds slotsPerDay=7, indices 0..6) -> 422
      const invalidSlotVenue = await request(app)
        .post('/api/venues')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          code: 'LH-103',
          name: 'Babbage Hall',
          building: 'Aryabhata',
          floor: 1,
          capacity: 80,
          venueTypeId,
          unavailableSlots: [{ day: 1, slot: 9 }],
        });
      expect(invalidSlotVenue.status).toBe(422);
    });

    it('validates break straddling on CourseOffering session duration', async () => {
      // Setup Dept, Program, Cohort, Educator, VenueType, Course
      const dept = (await request(app).post('/api/departments').set('Authorization', `Bearer ${tokenA}`).send({ name: 'CS', code: 'CS' })).body;
      const prog = (await request(app).post('/api/programs').set('Authorization', `Bearer ${tokenA}`).send({ departmentId: dept._id, name: 'BTech', code: 'BT' })).body;
      const cohort = (await request(app).post('/api/cohorts').set('Authorization', `Bearer ${tokenA}`).send({
        departmentId: dept._id, programId: prog._id, code: 'CS-1A', name: 'CS Year 1 Sec A', academicYear: 1, semester: 1, section: 'A', headcount: 60,
      })).body;
      const educator = (await request(app).post('/api/educators').set('Authorization', `Bearer ${tokenA}`).send({
        departmentId: dept._id, employeeCode: 'EMP-1', name: 'Prof X', email: 'prof.x@ait.edu', maxHoursPerDay: 4, maxHoursPerWeek: 18,
      })).body;
      const vt = (await request(app).post('/api/venue-types').set('Authorization', `Bearer ${tokenA}`).send({ code: 'LAB', name: 'Lab', isSpecialized: true })).body;
      const course = (await request(app).post('/api/courses').set('Authorization', `Bearer ${tokenA}`).send({
        departmentId: dept._id, code: 'CS101', name: 'Intro', type: 'LAB', lectureHours: 0, practicalHours: 4, requiredVenueTypeId: vt._id,
      })).body;

      // Valid offering: session duration 2 (can fit in slots 0-3 or 4-6)
      const validOffering = await request(app)
        .post('/api/offerings')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          courseId: course._id,
          cohortId: cohort._id,
          educatorId: educator._id,
          sessionsPerWeek: 2,
          sessionDurationSlots: 2,
          requiredVenueTypeId: vt._id,
        });
      expect(validOffering.status).toBe(201);

      // Invalid offering: session duration 8 exceeds slotsPerDay=7 -> 422
      const invalidOffering = await request(app)
        .post('/api/offerings')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          courseId: course._id,
          cohortId: cohort._id,
          educatorId: educator._id,
          sessionsPerWeek: 1,
          sessionDurationSlots: 8,
          requiredVenueTypeId: vt._id,
        });
      expect(invalidOffering.status).toBe(422);
    });

    it('validates DynamicHODRule against time configuration and break straddles', async () => {
      const dept = (await request(app).post('/api/departments').set('Authorization', `Bearer ${tokenA}`).send({ name: 'CS', code: 'CS' })).body;

      // Invalid targetDay (Day 6 is Saturday, but Tenant A only operates Mon-Fri [1..5])
      const invalidDayRule = await request(app)
        .post('/api/rules')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          departmentId: dept._id,
          name: 'Saturday Blackout',
          ruleType: 'TEMPORAL_BLACKOUT',
          targetDay: 6,
        });
      expect(invalidDayRule.status).toBe(422);

      // Session straddles break: Break is after period 4 (between slot 3 and 4).
      // Session starting at slot 3 with duration 2 covers slots [3, 4] -> straddles Lunch Recess!
      const straddleRule = await request(app)
        .post('/api/rules')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          departmentId: dept._id,
          name: 'Lunch Straddle Rule',
          ruleType: 'CONTIGUOUS_BLOCK',
          targetSlot: 3,
          targetDuration: 2,
        });
      expect(straddleRule.status).toBe(422);
      expect(straddleRule.body.detail).toContain('straddles');

      // Valid rule: slot 0 with duration 2 (slots [0, 1] before break)
      const validRule = await request(app)
        .post('/api/rules')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          departmentId: dept._id,
          name: 'Morning Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          targetSlot: 0,
          targetDuration: 2,
        });
      expect(validRule.status).toBe(201);
    });
  });

  describe('Onboarding Autosave & State Endpoints', () => {
    it('fetches onboarding state, performs debounced step autosaves, and completes onboarding', async () => {
      // 1. GET state
      const stateRes = await request(app)
        .get('/api/onboarding/state')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(stateRes.status).toBe(200);
      expect(stateRes.body.status).toBe('step_1');
      expect(stateRes.body.institution.name).toBe('Alpha Institute of Technology');

      // 2. Autosave step 1
      const step1Res = await request(app)
        .patch('/api/onboarding/step/1')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          academicYear: '2026-2027',
          term: 'ODD',
          signatories: [{ role: 'Dean', name: 'Dr. Dean', title: 'Dean of Academics' }],
        });
      expect(step1Res.status).toBe(200);
      expect(step1Res.body.success).toBe(true);
      expect(step1Res.body.savedStep).toBe(1);

      // 3. Autosave step 2 (updates timeConfig)
      const step2Res = await request(app)
        .patch('/api/onboarding/step/2')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          timeConfig: {
            days: [1, 2, 3, 4, 5, 6],
            slotsPerDay: 8,
          },
        });
      expect(step2Res.status).toBe(200);

      // Verify updated state
      const updatedState = await request(app)
        .get('/api/onboarding/state')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(updatedState.body.institution.timeConfig.slotsPerDay).toBe(8);

      // 4. Complete onboarding
      const completeRes = await request(app)
        .post('/api/onboarding/complete')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.status).toBe('complete');
    });

    it('enforces HOD departmental scoping: HOD cannot mutate resources outside designated department', async () => {
      const deptCSE = (await request(app).post('/api/departments').set('Authorization', `Bearer ${tokenA}`).send({ name: 'CS', code: 'CS' })).body;
      const deptECE = (await request(app).post('/api/departments').set('Authorization', `Bearer ${tokenA}`).send({ name: 'EC', code: 'EC' })).body;

      const hodUser = await User.create({
        institutionId: institutionA._id,
        email: 'hod.cse@ait.edu',
        passwordHash: 'dummy',
        name: 'HOD CSE',
        role: 'HOD',
        departmentId: deptCSE._id,
      });

      const tokenHOD = signAccessToken(
        {
          userId: hodUser._id.toString(),
          institutionId: institutionA._id.toString(),
          role: hodUser.role,
          departmentId: deptCSE._id.toString(),
        },
        testConfig.JWT_ACCESS_SECRET
      );

      // HOD can create course in their designated department (CSE)
      const allowedRes = await request(app)
        .post('/api/courses')
        .set('Authorization', `Bearer ${tokenHOD}`)
        .send({
          departmentId: deptCSE._id,
          code: 'CS201',
          name: 'Data Structures',
          type: 'THEORY',
          lectureHours: 3,
        });
      expect(allowedRes.status).toBe(201);

      // HOD cannot create course in another department (ECE) -> 403 Forbidden
      const forbiddenRes = await request(app)
        .post('/api/courses')
        .set('Authorization', `Bearer ${tokenHOD}`)
        .send({
          departmentId: deptECE._id,
          code: 'EC201',
          name: 'Signals & Systems',
          type: 'THEORY',
          lectureHours: 3,
        });
      expect(forbiddenRes.status).toBe(403);
      expect(forbiddenRes.body.title).toBe('Forbidden');
    });

    it('rejects creation with validation errors (e.g., negative headcount, empty code)', async () => {
      const dept = (await request(app).post('/api/departments').set('Authorization', `Bearer ${tokenA}`).send({ name: 'CS', code: 'CS' })).body;
      const prog = (await request(app).post('/api/programs').set('Authorization', `Bearer ${tokenA}`).send({ departmentId: dept._id, name: 'BTech', code: 'BT' })).body;

      // Negative headcount on cohort
      const badCohort = await request(app)
        .post('/api/cohorts')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          departmentId: dept._id,
          programId: prog._id,
          code: 'CS-BAD',
          name: 'Bad Cohort',
          academicYear: 1,
          semester: 1,
          section: 'A',
          headcount: -5,
        });
      expect(badCohort.status).toBe(422);
      expect(badCohort.body.errors).toBeDefined();

      // Empty department code
      const badDept = await request(app)
        .post('/api/departments')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Valid Name', code: '' });
      expect(badDept.status).toBe(422);
    });

    it('creates, reads, and deletes student groups and elective baskets', async () => {
      const dept = (await request(app).post('/api/departments').set('Authorization', `Bearer ${tokenA}`).send({ name: 'CS', code: 'CS' })).body;
      const prog = (await request(app).post('/api/programs').set('Authorization', `Bearer ${tokenA}`).send({ departmentId: dept._id, name: 'BTech', code: 'BT' })).body;
      const cohort = (await request(app).post('/api/cohorts').set('Authorization', `Bearer ${tokenA}`).send({
        departmentId: dept._id, programId: prog._id, code: 'CS-1A', name: 'CS Year 1 Sec A', academicYear: 1, semester: 1, section: 'A', headcount: 60,
      })).body;
      const course1 = (await request(app).post('/api/courses').set('Authorization', `Bearer ${tokenA}`).send({
        departmentId: dept._id, code: 'EL1', name: 'Elective 1', type: 'ELECTIVE', lectureHours: 3,
      })).body;

      // Student Group
      const groupRes = await request(app)
        .post('/api/student-groups')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ cohortId: cohort._id, code: 'G1', name: 'Batch 1', headcount: 30 });
      expect(groupRes.status).toBe(201);
      expect(groupRes.body.code).toBe('G1');

      // Elective Basket
      const basketRes = await request(app)
        .post('/api/elective-baskets')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          departmentId: dept._id,
          code: 'BASKET-1',
          name: 'Technical Electives',
          courseIds: [course1._id],
          cohortIds: [cohort._id],
        });
      expect(basketRes.status).toBe(201);

      // List & delete
      const basketsList = await request(app)
        .get('/api/elective-baskets')
        .set('Authorization', `Bearer ${tokenA}`);
      expect(basketsList.body).toHaveLength(1);

      const delBasket = await request(app)
        .delete(`/api/elective-baskets/${basketRes.body._id}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(delBasket.status).toBe(200);
    });
  });
});

