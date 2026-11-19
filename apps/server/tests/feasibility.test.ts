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
  VenueType,
  Venue,
  Educator,
  Course,
  CourseOffering,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

describe('Pre-Solve Feasibility Engine (/api/onboarding/feasibility-check)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5005,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_feasibility',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-feasibility-secret-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-feasibility-refresh-secret-32-chars!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institution: any;
  let admin: any;
  let token: string;

  let dept: any;
  let prog: any;
  let cohortA: any;
  let educatorRao: any;
  let vtHall: any;
  let vtLab: any;
  let labVenue: any;
  let courseAlgorithms: any;
  let courseLab: any;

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

    // Active timeConfig: 5 days (Mon-Fri) * 7 slots/day = 35 total slots/week
    institution = await Institution.create({
      name: 'Apex Institute of Technology',
      code: 'AIT',
      slug: 'ait',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
      onboarding: { status: 'step_6' },
    });

    admin = await User.create({
      institutionId: institution._id,
      email: 'admin@apextech.edu',
      passwordHash: 'dummy',
      name: 'Admin Apex',
      role: 'ADMIN',
    });

    token = signAccessToken(
      {
        userId: admin._id.toString(),
        institutionId: institution._id.toString(),
        role: admin.role,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    dept = await Department.create({
      institutionId: institution._id,
      name: 'Computer Science',
      code: 'CSE',
    });

    prog = await Program.create({
      institutionId: institution._id,
      departmentId: dept._id,
      name: 'B.Tech CS',
      code: 'B.TECH-CSE',
      durationYears: 4,
    });

    cohortA = await Cohort.create({
      institutionId: institution._id,
      departmentId: dept._id,
      programId: prog._id,
      code: 'CSE-3A',
      name: 'B.Tech CSE Year 3 Section A',
      academicYear: 3,
      semester: 5,
      section: 'A',
      headcount: 64,
    });

    educatorRao = await Educator.create({
      institutionId: institution._id,
      employeeCode: 'EMP-101',
      name: 'Prof. A. Rao',
      email: 'a.rao@apextech.edu',
      departmentId: dept._id,
      maxHoursPerDay: 4,
      maxHoursPerWeek: 16,
    });

    vtHall = await VenueType.create({
      institutionId: institution._id,
      code: 'LECTURE_HALL',
      name: 'Lecture Hall',
      isSpecialized: false,
    });

    vtLab = await VenueType.create({
      institutionId: institution._id,
      code: 'COMPUTER_LAB',
      name: 'Computing Laboratory',
      isSpecialized: true,
    });

    await Venue.create({
      institutionId: institution._id,
      code: 'LH-101',
      name: 'Alan Turing Hall',
      building: 'Block A',
      floor: 1,
      capacity: 80,
      venueTypeId: vtHall._id,
    });

    labVenue = await Venue.create({
      institutionId: institution._id,
      code: 'LAB-AI',
      name: 'AI Computing Lab',
      building: 'Block B',
      floor: 2,
      capacity: 40,
      venueTypeId: vtLab._id,
      unavailableSlots: [],
    });

    courseAlgorithms = await Course.create({
      institutionId: institution._id,
      departmentId: dept._id,
      code: 'CS301',
      name: 'Algorithms',
      type: 'THEORY',
      lectureHours: 4,
      requiredVenueTypeId: vtHall._id,
    });

    courseLab = await Course.create({
      institutionId: institution._id,
      departmentId: dept._id,
      code: 'CS391',
      name: 'Algorithms Lab',
      type: 'LAB',
      practicalHours: 2,
      requiredVenueTypeId: vtLab._id,
    });
  });

  async function clearDatabase() {
    await Institution.deleteMany({});
    await User.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Department.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Program.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Cohort.deleteMany({}).setOptions({ skipTenantScoping: true });
    await VenueType.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Venue.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Educator.deleteMany({}).setOptions({ skipTenantScoping: true });
    await Course.deleteMany({}).setOptions({ skipTenantScoping: true });
    await CourseOffering.deleteMany({}).setOptions({ skipTenantScoping: true });
  }

  it('returns 200 OK (feasible) when all curricular demands are within capacity bounds', async () => {
    // 4 hours of CS301 (4 sessions x 1 slot) + 2 hours of CS391 (1 session x 2 slots) = 6 slots
    // 6 slots <= 35 usable slots
    // Educator load: 6 hours <= 16 hours cap
    // Lab demand: 2 hours <= 35 hours available
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseAlgorithms._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 4,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtHall._id,
    });

    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseLab._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
    });

    const res = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.feasible).toBe(true);
    expect(res.body.deficits).toHaveLength(0);
    expect(res.body.cohortFeasibility).toHaveLength(1);
    expect(res.body.cohortFeasibility[0].cohortCode).toBe('CSE-3A');
    expect(res.body.cohortFeasibility[0].requiredSlots).toBe(6);
    expect(res.body.cohortFeasibility[0].availableSlots).toBe(35);
    expect(res.body.cohortFeasibility[0].gap).toBe(29);
  });

  it('Formula 1: catches Cohort Timeslot Capacity Bound violation and returns 422 with explanation', async () => {
    // Total available slots in week: 5 days * 7 = 35 slots
    // Create offerings totaling 38 slots for cohortA
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseAlgorithms._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 38,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtHall._id,
    });

    const res = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(422);
    expect(res.body.feasible).toBe(false);
    expect(res.body.title).toContain('Curricular Demand Exceeds');

    const cohortDeficit = res.body.deficits.find((d: any) => d.type === 'COHORT_CAPACITY');
    expect(cohortDeficit).toBeDefined();
    expect(cohortDeficit.cohortCode).toBe('CSE-3A');
    expect(cohortDeficit.requiredSlots).toBe(38);
    expect(cohortDeficit.availableSlots).toBe(35);
    expect(cohortDeficit.deficit).toBe(3);
    expect(cohortDeficit.explanation).toContain('Cohort CSE-3A requires 38 weekly slot-hours');
  });

  it('Formula 2: catches Educator Workload Bound violation and returns 422 with explanation', async () => {
    // Educator maxHoursPerWeek = 16, maxHoursPerDay = 4 (5 days * 4 = 20, so bound is min(16, 20) = 16)
    // Assign 18 hours
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseAlgorithms._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 18,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtHall._id,
    });

    const res = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(422);
    expect(res.body.feasible).toBe(false);

    const educatorDeficit = res.body.deficits.find((d: any) => d.type === 'EDUCATOR_WORKLOAD');
    expect(educatorDeficit).toBeDefined();
    expect(educatorDeficit.educatorName).toBe('Prof. A. Rao');
    expect(educatorDeficit.assignedSlots).toBe(18);
    expect(educatorDeficit.maxSlots).toBe(16);
    expect(educatorDeficit.excess).toBe(2);
    expect(educatorDeficit.explanation).toContain('Prof. A. Rao is assigned 18 hours/week, which exceeds their weekly cap of 16 hours.');
  });

  it('Formula 3: catches Specialized Venue Type Sufficiency Bound violation and returns 422 with explanation', async () => {
    // vtLab has 1 lab venue (labVenue) with 35 usable slots (0 unavailable)
    // Create multiple cohorts and offerings demanding 38 lab hours
    const cohortB = await Cohort.create({
      institutionId: institution._id,
      departmentId: dept._id,
      programId: prog._id,
      code: 'CSE-3B',
      name: 'B.Tech CSE Year 3 Section B',
      academicYear: 3,
      semester: 5,
      section: 'B',
      headcount: 64,
    });

    const educatorSundaram = await Educator.create({
      institutionId: institution._id,
      employeeCode: 'EMP-102',
      name: 'Dr. Meenakshi Sundaram',
      email: 'm.sundaram@apextech.edu',
      departmentId: dept._id,
      maxHoursPerDay: 4,
      maxHoursPerWeek: 25,
    });

    // 10 sessions x 2 slots = 20 slots for Cohort A
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseLab._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 10,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
    });

    // 10 sessions x 2 slots = 20 slots for Cohort B (total demand: 40 slots)
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseLab._id,
      cohortId: cohortB._id,
      educatorId: educatorSundaram._id,
      sessionsPerWeek: 10,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
    });

    const res = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(422);
    expect(res.body.feasible).toBe(false);

    const venueDeficit = res.body.deficits.find((d: any) => d.type === 'VENUE_CAPACITY');
    expect(venueDeficit).toBeDefined();
    expect(venueDeficit.venueTypeName).toBe('Computing Laboratory');
    expect(venueDeficit.demandSlots).toBe(40);
    expect(venueDeficit.supplySlots).toBe(35);
    expect(venueDeficit.deficit).toBe(5);
    expect(venueDeficit.explanation).toContain('Specialized facility Computing Laboratory has a demand of 40 hours, but the institution only has 35 available lab slot-hours.');
  });

  it('correctly accounts for venue unavailableSlots when calculating specialized venue supply', async () => {
    // Add 5 unavailable slots to labVenue
    labVenue.unavailableSlots = [
      { day: 1, slot: 0 },
      { day: 1, slot: 1 },
      { day: 2, slot: 0 },
      { day: 2, slot: 1 },
      { day: 3, slot: 0 },
    ];
    await labVenue.save();

    // Available lab supply should now be 35 - 5 = 30 slots
    // If demand is 32 slots: deficit should be 32 - 30 = 2 slots
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseLab._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 16,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
    });

    const res = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(422);
    const venueDeficit = res.body.deficits.find((d: any) => d.type === 'VENUE_CAPACITY');
    expect(venueDeficit).toBeDefined();
    expect(venueDeficit.supplySlots).toBe(30);
    expect(venueDeficit.demandSlots).toBe(32);
    expect(venueDeficit.deficit).toBe(2);
  });

  it('aggregates multiple concurrent deficits across cohorts, educators, and venues', async () => {
    // Break Formula 1: Cohort A demands 38 slots (cap: 35)
    // Break Formula 2: Educator Rao assigned 38 slots (cap: 16)
    // Break Formula 3: Lab demands 38 slots (supply: 35)
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseLab._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 19,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
    });

    const res = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(422);
    expect(res.body.feasible).toBe(false);
    expect(res.body.deficits).toHaveLength(3);

    const types = res.body.deficits.map((d: any) => d.type);
    expect(types).toContain('COHORT_CAPACITY');
    expect(types).toContain('EDUCATOR_WORKLOAD');
    expect(types).toContain('VENUE_CAPACITY');
  });

  it('correctly accounts for educator unavailableSlots when calculating educator capacity', async () => {
    // Educator Rao has maxHoursPerWeek: 16, usable slots in week: 35
    // Add 25 unavailable slots -> available slots becomes Math.min(16, 35 - 25) = 10
    educatorRao.unavailableSlots = Array.from({ length: 25 }, (_, i) => ({
      day: Math.floor(i / 7) + 1,
      slot: i % 7,
    }));
    await educatorRao.save();

    // Offering demands 12 slots (6 sessions * 2 slots), which is <= maxHoursPerWeek (16)
    // but exceeds available slots (10) due to blackouts
    await CourseOffering.create({
      institutionId: institution._id,
      courseId: courseAlgorithms._id,
      cohortId: cohortA._id,
      educatorId: educatorRao._id,
      sessionsPerWeek: 6,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtHall._id,
    });

    const res = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(422);
    const educatorDeficit = res.body.deficits.find((d: any) => d.type === 'EDUCATOR_WORKLOAD');
    expect(educatorDeficit).toBeDefined();
    expect(educatorDeficit.assignedSlots).toBe(12);
    expect(educatorDeficit.maxSlots).toBe(10);
    expect(educatorDeficit.excess).toBe(2);
  });
});

