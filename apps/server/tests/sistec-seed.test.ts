import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  Institution,
  User,
  RefreshToken,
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
  Timetable,
  AuditLog,
} from '../src/models/index.js';
import { seedSistecShowcase, SISTEC_CREDENTIALS } from '../src/seeds/sistecSeed.js';
import { buildSolveRequest } from '../src/solver/solveRequestBuilder.js';

describe('SISTec-R Showcase Tenant Seed & End-to-End API Verification', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5009,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_sistec_seed',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-sistec-access-secret-at-least-32-chars!',
    JWT_REFRESH_SECRET: 'test-sistec-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  async function clearDatabase() {
    await Promise.all([
      Institution.deleteMany({}),
      User.deleteMany({}).setOptions({ skipTenantScoping: true }),
      RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Department.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Program.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Cohort.deleteMany({}).setOptions({ skipTenantScoping: true }),
      StudentGroup.deleteMany({}).setOptions({ skipTenantScoping: true }),
      VenueType.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Venue.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Educator.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Course.deleteMany({}).setOptions({ skipTenantScoping: true }),
      ElectiveBasket.deleteMany({}).setOptions({ skipTenantScoping: true }),
      CourseOffering.deleteMany({}).setOptions({ skipTenantScoping: true }),
      DynamicHODRule.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Timetable.deleteMany({}).setOptions({ skipTenantScoping: true }),
      AuditLog.deleteMany({}).setOptions({ skipTenantScoping: true }),
    ]);
  }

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
  });

  function assertZeroSessionConflicts(sessions: any[]) {
    const educatorBusy = new Set<string>();
    const venueBusy = new Set<string>();
    const cohortBusy = new Set<string>();

    for (const s of sessions) {
      const day = Number(s.day ?? s.dayOfWeek);
      const start = Number(s.slot ?? s.startSlotIndex ?? 0);
      const dur = Number(s.duration ?? s.durationSlots ?? 1);
      const eduId = (s.educatorId?._id ?? s.educatorId).toString();
      const venId = (s.venueId?._id ?? s.venueId).toString();
      const cohId = (s.cohortId?._id ?? s.cohortId).toString();

      expect(day).toBeGreaterThanOrEqual(1);
      expect(day).toBeLessThanOrEqual(6);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(start + dur).toBeLessThanOrEqual(6);
      // Lunch break sits after 4th slot (between slot index 3 and 4)
      expect(start < 4 && start + dur > 4).toBe(false);

      for (let offset = 0; offset < dur; offset++) {
        const slot = start + offset;
        const eduKey = `${eduId}:${day}:${slot}`;
        const venKey = `${venId}:${day}:${slot}`;
        const cohKey = `${cohId}:${day}:${slot}`;

        expect(educatorBusy.has(eduKey), `Educator clash at ${eduKey}`).toBe(false);
        expect(venueBusy.has(venKey), `Venue clash at ${venKey}`).toBe(false);
        expect(cohortBusy.has(cohKey), `Cohort clash at ${cohKey}`).toBe(false);

        educatorBusy.add(eduKey);
        venueBusy.add(venKey);
        cohortBusy.add(cohKey);
      }
    }
  }

  it('seeds SISTEC-R idempotently with exact entity counts and zero timetable conflicts', async () => {
    const first = await seedSistecShowcase();
    const second = await seedSistecShowcase();

    expect(second.institutionName).toBe(SISTEC_CREDENTIALS.institutionName);
    expect(second.institutionCode).toBe(SISTEC_CREDENTIALS.institutionCode);
    expect(second.counts).toEqual({
      departments: 1,
      programs: 1,
      cohorts: 2,
      studentGroups: 4,
      venueTypes: 2,
      venues: 6,
      educators: 11,
      courses: 17,
      electiveBaskets: 1,
      offerings: 34,
      rules: 4,
      sessions: 60,
    });
    expect(first.counts).toEqual(second.counts);

    const instCount = await Institution.countDocuments({ code: SISTEC_CREDENTIALS.institutionCode });
    expect(instCount).toBe(1);

    const tt = await Timetable.findById(second.timetableId).setOptions({ skipTenantScoping: true });
    expect(tt).not.toBeNull();
    expect(tt!.status).toBe('PUBLISHED');
    expect(tt!.sessions).toHaveLength(60);

    const totalHours = tt!.sessions.reduce((acc: number, s: any) => acc + (s.duration || 1), 0);
    expect(totalHours).toBe(72); // 36 hours * 2 cohorts

    assertZeroSessionConflicts(tt!.sessions);

    // Build OR-Tools SolveRequestPayload cleanly
    const solvePayload = await buildSolveRequest(second.institutionId);
    expect(solvePayload.timeConfig.days).toEqual([1, 2, 3, 4, 5, 6]);
    expect(solvePayload.timeConfig.dayStart).toBe('09:35');
    expect(solvePayload.offerings).toHaveLength(34);
    expect(solvePayload.electiveBaskets).toHaveLength(1);
    expect(solvePayload.hodRules).toHaveLength(4);
  });

  it('authenticates seeded admin, returns populated workspace data, passes feasibility, handles disruption, and serves all exports', async () => {
    const seeded = await seedSistecShowcase();

    // 1. Login
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: SISTEC_CREDENTIALS.email,
        password: SISTEC_CREDENTIALS.password,
      })
      .expect(200);

    const cookies = loginRes.headers['set-cookie'];
    expect(cookies).toBeDefined();
    expect(loginRes.body.user.email).toBe(SISTEC_CREDENTIALS.email);
    expect(loginRes.body.user.emailVerified).toBe(true);
    expect(loginRes.body.institution.name).toBe(SISTEC_CREDENTIALS.institutionName);
    expect(loginRes.body.institution.isDemo).toBe(false);
    expect(loginRes.body.institution.timeConfig.days).toEqual([1, 2, 3, 4, 5, 6]);
    expect(loginRes.body.institution.timeConfig.dayStart).toBe('09:35');

    // 2. Institution signatories
    const instRes = await request(app).get('/api/institution').set('Cookie', cookies).expect(200);
    const sigNames = (instRes.body.signatories || []).map((s: any) => s.name);
    expect(sigNames).toContain('Dr. Anuj Kumar Pal');
    expect(sigNames).toContain('Dr. Nikhlesh Pathik');

    // 3. Populated cohorts & HOD rules
    const cohortsRes = await request(app).get('/api/cohorts').set('Cookie', cookies).expect(200);
    expect(cohortsRes.body).toHaveLength(2);
    expect(cohortsRes.body[0].departmentId?.name).toContain('Computer Science');
    expect(cohortsRes.body.map((c: any) => c.baseVenueId?.code).sort()).toEqual(['LAB-8', 'ROOM-212']);

    const rulesRes = await request(app).get('/api/rules').set('Cookie', cookies).expect(200);
    expect(rulesRes.body).toHaveLength(4);
    expect(rulesRes.body.some((r: any) => Boolean(r.courseOfferingId?.courseId?.code || r.educatorId?.employeeCode))).toBe(true);

    // 4. Active / detailed timetable population
    const activeRes = await request(app)
      .get(`/api/timetables/${seeded.timetableId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(activeRes.body.sessions).toHaveLength(60);
    expect(activeRes.body.sessions[0].courseCode).toBeTruthy();
    expect(activeRes.body.sessions[0].educatorCode).toBeTruthy();
    expect(activeRes.body.sessions[0].venueCode).toBeTruthy();
    expect(activeRes.body.sessions[0].cohortCode).toBeTruthy();

    // 5. Onboarding feasibility check
    const feasRes = await request(app)
      .post('/api/onboarding/feasibility-check')
      .set('Cookie', cookies)
      .send({})
      .expect(200);
    expect(feasRes.body.feasible).toBe(true);

    // 6. Disruption recovery: Faculty Absence (FAC-BB Day 1 & FAC-HY Day 1) & Venue Maintenance (LAB-8 Day 6 & LAB-7-6 Day 1)
    const bbDisruptRes = await request(app)
      .post(`/api/timetables/${seeded.timetableId}/disrupt`)
      .set('Cookie', cookies)
      .send({
        scenario: 'FACULTY_ABSENCE',
        educatorId: 'FAC-BB',
        day: 1,
        reason: 'UI educator disruption target check',
      })
      .expect(200);

    expect(bbDisruptRes.body.affectedCount).toBe(1);
    expect(bbDisruptRes.body.reassignedCount).toBe(1);
    expect(bbDisruptRes.body.retainedPercentage).toBe(100);
    assertZeroSessionConflicts(bbDisruptRes.body.timetable.sessions);

    const lab8SatDisruptRes = await request(app)
      .post(`/api/timetables/${seeded.timetableId}/disrupt`)
      .set('Cookie', cookies)
      .send({
        scenario: 'VENUE_UNAVAILABLE',
        venueId: 'LAB-8',
        day: 6,
        reason: 'UI venue disruption target check',
      })
      .expect(200);

    expect(lab8SatDisruptRes.body.affectedCount).toBe(5);
    expect(lab8SatDisruptRes.body.reassignedCount).toBe(5);
    expect(lab8SatDisruptRes.body.retainedPercentage).toBe(100);
    assertZeroSessionConflicts(lab8SatDisruptRes.body.timetable.sessions);

    const eduDisruptRes = await request(app)
      .post(`/api/timetables/${seeded.timetableId}/disrupt`)
      .set('Cookie', cookies)
      .send({
        scenario: 'FACULTY_ABSENCE',
        educatorId: 'FAC-HY',
        day: 1,
        reason: 'Medical leave check',
      })
      .expect(200);

    expect(eduDisruptRes.body.affectedCount).toBeGreaterThanOrEqual(1);
    expect(eduDisruptRes.body.reassignedCount).toBe(eduDisruptRes.body.affectedCount);
    expect(eduDisruptRes.body.retainedPercentage).toBeGreaterThanOrEqual(97);
    assertZeroSessionConflicts(eduDisruptRes.body.timetable.sessions);

    const venueDisruptRes = await request(app)
      .post(`/api/timetables/${seeded.timetableId}/disrupt`)
      .set('Cookie', cookies)
      .send({
        scenario: 'VENUE_UNAVAILABLE',
        venueId: 'LAB-7-6',
        day: 1,
        reason: 'Lab power maintenance check',
      })
      .expect(200);

    expect(venueDisruptRes.body.affectedCount).toBeGreaterThanOrEqual(1);
    expect(venueDisruptRes.body.reassignedCount).toBe(venueDisruptRes.body.affectedCount);
    expect(venueDisruptRes.body.retainedPercentage).toBeGreaterThanOrEqual(97);
    assertZeroSessionConflicts(venueDisruptRes.body.timetable.sessions);

    // 7. All 4 export endpoints
    const pdfRes = await request(app)
      .get(`/api/exports/pdf/wall-charts?timetableId=${seeded.timetableId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(pdfRes.headers['content-type']).toBe('application/pdf');
    const pdfBuf = Buffer.isBuffer(pdfRes.body) ? pdfRes.body : Buffer.from(pdfRes.text || '');
    expect(pdfBuf.toString('utf8', 0, 5)).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(2000);

    const masterCsvRes = await request(app)
      .get(`/api/exports/csv/master?timetableId=${seeded.timetableId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(masterCsvRes.text).toContain('V-SEM-CSE-1');
    expect(masterCsvRes.text).toContain('V-SEM-CSE-2');
    expect(masterCsvRes.text).toContain('Saturday');
    expect(masterCsvRes.text).toContain('09:35');

    const cohortId = cohortsRes.body[0]._id;
    const cohortCsvRes = await request(app)
      .get(`/api/exports/csv/cohort/${cohortId}?timetableId=${seeded.timetableId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(cohortCsvRes.text).toContain('Monday');
    expect(cohortCsvRes.text).toContain('09:35');

    const jsonRes = await request(app)
      .get(`/api/exports/json?timetableId=${seeded.timetableId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(jsonRes.body.institution.name).toBe(SISTEC_CREDENTIALS.institutionName);
    expect(jsonRes.body.sessions).toHaveLength(60);
  });
});
