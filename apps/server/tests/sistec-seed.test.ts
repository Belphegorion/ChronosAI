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
  TimetableSlot,
  GenerationRun,
  AcademicYear,
  Term,
  CalendarEvent,
  LeavePolicyConfig,
  LeaveBalance,
  LeaveLedgerEntry,
  LeaveDayOccupancy,
  LeaveRequest,
  SubstitutionAssignment,
  Notification,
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
    ENABLE_DNS_MX_CHECK: false,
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
      TimetableSlot.deleteMany({}).setOptions({ skipTenantScoping: true }),
      GenerationRun.deleteMany({}).setOptions({ skipTenantScoping: true }),
      AcademicYear.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Term.deleteMany({}).setOptions({ skipTenantScoping: true }),
      CalendarEvent.deleteMany({}).setOptions({ skipTenantScoping: true }),
      LeavePolicyConfig.deleteMany({}).setOptions({ skipTenantScoping: true }),
      LeaveBalance.deleteMany({}).setOptions({ skipTenantScoping: true }),
      LeaveLedgerEntry.deleteMany({}).setOptions({ skipTenantScoping: true }),
      LeaveDayOccupancy.deleteMany({}).setOptions({ skipTenantScoping: true }),
      LeaveRequest.deleteMany({}).setOptions({ skipTenantScoping: true }),
      SubstitutionAssignment.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Notification.deleteMany({}).setOptions({ skipTenantScoping: true }),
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

    const instDoc = await Institution.findById(second.institutionId).lean();
    expect(instDoc?.workingWeekConfig?.workingDays).toEqual([1, 2, 3, 4, 5, 6]);
    expect(instDoc?.workingWeekConfig?.daySchedules?.find((d: any) => d.day === 6)?.mode).toBe('FULL_DAY');

    expect(second.syncedSlotsCount).toBe(72);
    expect(second.calendarEventsCount).toBe(4);
    expect(second.leavePoliciesCount).toBe(6);

    const slotDocs = await TimetableSlot.find({ timetableId: second.timetableId }).setOptions({
      skipTenantScoping: true,
    });
    expect(slotDocs).toHaveLength(72);
    expect(slotDocs.filter((s) => s.isElective)).toHaveLength(6);

    const termDoc = await Term.findById(second.termId).setOptions({ skipTenantScoping: true });
    expect(termDoc?.activeTimetableId?.toString()).toBe(second.timetableId);

    const tt = await Timetable.findById(second.timetableId).setOptions({ skipTenantScoping: true });
    expect(tt).not.toBeNull();
    expect(tt!.status).toBe('PUBLISHED');
    expect(tt!.academicYearId?.toString()).toBe(second.academicYearId);
    expect(tt!.termId?.toString()).toBe(second.termId);
    expect(tt!.sessions).toHaveLength(60);

    const totalHours = tt!.sessions.reduce((acc: number, s: any) => acc + (s.duration || 1), 0);
    expect(totalHours).toBe(72); // 36 hours * 2 cohorts

    assertZeroSessionConflicts(tt!.sessions);

    // Build OR-Tools SolveRequestPayload cleanly (including incremental warm-start from TimetableSlot)
    const sampleOfferingId = tt!.sessions[0].courseOfferingId!.toString();
    const solvePayload = await buildSolveRequest(second.institutionId, {
      parentTimetableId: second.timetableId,
      incrementalMode: true,
      fixedOfferingIds: [sampleOfferingId],
    });
    expect(solvePayload.timeConfig.days).toEqual([1, 2, 3, 4, 5, 6]);
    expect(solvePayload.timeConfig.dayStart).toBe('09:35');
    expect(solvePayload.offerings).toHaveLength(34);
    expect(solvePayload.electiveBaskets).toHaveLength(1);
    expect(solvePayload.hodRules).toHaveLength(4);
    expect(solvePayload.warmStartSessions).toHaveLength(60);
    expect(solvePayload.fixedSessions?.length).toBeGreaterThanOrEqual(1);
    expect(solvePayload.fixedSessions?.every((fs) => fs.courseOfferingId === sampleOfferingId)).toBe(true);

    // Verify re-seed purges leftover GenerationRun & child artifacts cleanly
    await GenerationRun.create({
      institutionId: second.institutionId,
      academicYear: 'JUL-DEC-2026',
      term: 'ODD',
      inputHash: 'stale-run-hash',
      status: 'OPTIMAL',
      timeConfigSnapshot: instDoc!.timeConfig,
    });
    const third = await seedSistecShowcase();
    expect(
      await GenerationRun.countDocuments({ institutionId: second.institutionId }).setOptions({
        skipTenantScoping: true,
      })
    ).toBe(0);
    expect(
      await TimetableSlot.countDocuments({ institutionId: third.institutionId }).setOptions({
        skipTenantScoping: true,
      })
    ).toBe(72);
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

    const excelMasterRes = await request(app)
      .get(`/api/exports/excel/master?timetableId=${seeded.timetableId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(excelMasterRes.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );

    const excelCohortRes = await request(app)
      .get(`/api/exports/excel/cohort/${cohortId}?timetableId=${seeded.timetableId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(excelCohortRes.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  });

  it('projects 6-day Mon-Sat calendar, meets term teaching compliance, recovers all 66 educator & 36 venue disruptions, and handles Saturday leave + substitution', async () => {
    const seeded = await seedSistecShowcase();

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: SISTEC_CREDENTIALS.email,
        password: SISTEC_CREDENTIALS.password,
      })
      .expect(200);
    const cookies = loginRes.headers['set-cookie'];

    // 1. AcademicYear, Term, Leave Policies
    const yearsRes = await request(app).get('/api/calendar/academic-years').set('Cookie', cookies).expect(200);
    expect(yearsRes.body.data).toHaveLength(1);
    expect(yearsRes.body.data[0].status).toBe('ACTIVE');

    const termsRes = await request(app).get('/api/calendar/terms').set('Cookie', cookies).expect(200);
    expect(termsRes.body.data).toHaveLength(1);
    expect(termsRes.body.data[0].code).toBe('JUL-DEC-2026');
    expect(termsRes.body.data[0].activeTimetableId).toBe(seeded.timetableId);

    const policiesRes = await request(app).get('/api/leave/policies').set('Cookie', cookies).expect(200);
    expect(policiesRes.body.policies.map((p: any) => p.code)).toEqual(['CL', 'SL', 'DL', 'EL', 'RH', 'LWP']);

    // 2. Calendar Range Projection: Saturday 2026-09-12 is WORKING_FULL with 11 sessions; Gandhi Jayanti 2026-10-02 is HOLIDAY
    const weekRes = await request(app)
      .get('/api/calendar/range?from=2026-09-07&to=2026-09-13&includeSessions=true')
      .set('Cookie', cookies)
      .expect(200);
    const satDay = weekRes.body.data.days.find((d: any) => d.dateKey === '2026-09-12');
    expect(satDay).toBeDefined();
    expect(satDay.classification).toBe('WORKING_FULL');
    expect(satDay.isWorkingDay).toBe(true);
    expect(satDay.sessions).toHaveLength(11);

    const holidayRes = await request(app)
      .get('/api/calendar/range?from=2026-10-02&to=2026-10-02&includeSessions=true')
      .set('Cookie', cookies)
      .expect(200);
    expect(holidayRes.body.data.days[0].classification).toBe('HOLIDAY');
    expect(holidayRes.body.data.days[0].sessions).toHaveLength(0);

    // 3. Teaching Compliance for ODD term
    const compRes = await request(app)
      .get(`/api/calendar/teaching-summary?termId=${seeded.termId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(compRes.body.data.dayCounts.compliant).toBe(true);
    expect(compRes.body.data.dayCounts.effectiveTeachingDays).toBeGreaterThanOrEqual(90);
    expect(compRes.body.data.cohorts).toHaveLength(2);
    expect(compRes.body.data.cohorts.every((c: any) => c.compliant)).toBe(true);

    // 4. Exhaustive Disruption Matrix (11 educators x 6 days + 6 venues x 6 days)
    const educators = await Educator.find({ institutionId: seeded.institutionId }).setOptions({
      skipTenantScoping: true,
    });
    const venues = await Venue.find({ institutionId: seeded.institutionId }).setOptions({
      skipTenantScoping: true,
    });

    for (const ed of educators) {
      for (let d = 1; d <= 6; d++) {
        const res = await request(app)
          .post(`/api/timetables/${seeded.timetableId}/disrupt`)
          .set('Cookie', cookies)
          .send({
            scenario: 'FACULTY_ABSENCE',
            educatorId: ed.employeeCode,
            day: d,
            dryRun: true,
          });
        expect(res.status, `FACULTY_ABSENCE failed for ${ed.employeeCode} day=${d}: ${res.body?.detail}`).toBe(200);
        assertZeroSessionConflicts(res.body.timetable.sessions);
      }
    }

    for (const v of venues) {
      for (let d = 1; d <= 6; d++) {
        const res = await request(app)
          .post(`/api/timetables/${seeded.timetableId}/disrupt`)
          .set('Cookie', cookies)
          .send({
            scenario: 'VENUE_UNAVAILABLE',
            venueId: v.code,
            day: d,
            dryRun: true,
          });
        expect(res.status, `VENUE_UNAVAILABLE failed for ${v.code} day=${d}: ${res.body?.detail}`).toBe(200);
        assertZeroSessionConflicts(res.body.timetable.sessions);
      }
    }

    // 5. Provision teacher account for FAC-HY & verify Saturday leave counts 1 working day + 2 impacted sessions
    const eduHY = educators.find((e) => e.employeeCode === 'FAC-HY')!;
    const provRes = await request(app)
      .post('/api/teachers/provision')
      .set('Cookie', cookies)
      .send({
        skipAccounts: false,
        teachers: [
          {
            employeeCode: eduHY.employeeCode,
            name: eduHY.name,
            departmentId: eduHY.departmentId.toString(),
            email: eduHY.email,
            accountMode: 'ADMIN_SET',
            password: 'SistecFaculty#2026!',
          },
        ],
      })
      .expect(200);
    expect(provRes.body.summary.accountsCreatedCount).toBe(1);

    const teacherLogin = await request(app)
      .post('/api/auth/login')
      .send({
        email: eduHY.email,
        password: 'SistecFaculty#2026!',
      })
      .expect(200);
    const teacherCookies = teacherLogin.headers['set-cookie'];

    const previewRes = await request(app)
      .post('/api/leave/me/requests/preview')
      .set('Cookie', teacherCookies)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2026-12-12',
        toDateKey: '2026-12-12',
        durationMode: 'FULL_DAY',
      })
      .expect(200);

    expect(previewRes.body.preview.valid).toBe(true);
    expect(previewRes.body.preview.countedDays).toBe(1);
    expect(previewRes.body.preview.dayBreakdown[0].dayStatus).toBe('WORKING_FULL');
    expect(previewRes.body.preview.impactedSessions).toHaveLength(3);

    const submitRes = await request(app)
      .post('/api/leave/me/requests')
      .set('Cookie', teacherCookies)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2026-12-12',
        toDateKey: '2026-12-12',
        durationMode: 'FULL_DAY',
        reason: 'Saturday family commitment',
      })
      .expect(201);
    const leaveId = submitRes.body.request.id;
    expect(submitRes.body.request.countedDays).toBe(1);
    expect(submitRes.body.request.impactedSessionCount).toBe(3);

    const approveRes = await request(app)
      .post(`/api/leave/approvals/${leaveId}/decide`)
      .set('Cookie', cookies)
      .send({ decision: 'APPROVE', comment: 'Approved for Saturday' })
      .expect(200);
    expect(approveRes.body.request.status).toBe('APPROVED');

    const subAssignments = await SubstitutionAssignment.find({ leaveRequestId: leaveId }).setOptions({
      skipTenantScoping: true,
    });
    expect(subAssignments).toHaveLength(3);

    const firstAssignmentId = subAssignments[0]._id.toString();
    const candRes = await request(app)
      .get(`/api/substitutions/candidates?assignmentId=${firstAssignmentId}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(candRes.body.candidates.some((c: any) => c.eligible)).toBe(true);

    // Assign eligible substitutes for all 3 Saturday sessions cleanly
    for (const assignment of subAssignments) {
      const cRes = await request(app)
        .get(`/api/substitutions/candidates?assignmentId=${assignment._id.toString()}`)
        .set('Cookie', cookies)
        .expect(200);
      const topEligible = (cRes.body.candidates || []).find((c: any) => c.eligible);
      expect(topEligible, `No eligible substitute for period ${assignment.period}`).toBeDefined();
      await request(app)
        .post('/api/substitutions/assign')
        .set('Cookie', cookies)
        .send({
          assignmentId: assignment._id.toString(),
          substituteEducatorId: topEligible.educatorId,
        })
        .expect(200);
    }

    // 6. Half-day split around 35m lunch break (afterSlot=4 => P1..P4 vs P5..P6)
    const firstHalfPrev = await request(app)
      .post('/api/leave/me/requests/preview')
      .set('Cookie', teacherCookies)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2026-12-19',
        toDateKey: '2026-12-19',
        durationMode: 'HALF_DAY',
        halfDaySession: 'FIRST_HALF',
      })
      .expect(200);
    expect(firstHalfPrev.body.preview.impactedSessions).toHaveLength(2);
    expect(firstHalfPrev.body.preview.impactedSessions.every((s: any) => s.slot < 4)).toBe(true);

    const secondHalfPrev = await request(app)
      .post('/api/leave/me/requests/preview')
      .set('Cookie', teacherCookies)
      .send({
        leaveCode: 'CL',
        fromDateKey: '2026-12-19',
        toDateKey: '2026-12-19',
        durationMode: 'HALF_DAY',
        halfDaySession: 'SECOND_HALF',
      })
      .expect(200);
    expect(secondHalfPrev.body.preview.impactedSessions).toHaveLength(1);
    expect(secondHalfPrev.body.preview.impactedSessions[0].slot).toBe(4);

    // 7. Calendar ICS export break-adjacent slot timing (Period 4 ends at 13:35, NOT 14:10)
    const cse1Cohort = await Cohort.findOne({ institutionId: seeded.institutionId, code: 'V-SEM-CSE-1' })
      .setOptions({ skipTenantScoping: true })
      .lean();
    const calIcsRes = await request(app)
      .get(`/api/exports/calendar/ics?from=2026-09-07&to=2026-09-08&cohortId=${cse1Cohort!._id.toString()}`)
      .set('Cookie', cookies)
      .expect(200);
    expect(calIcsRes.text).toContain('DTSTART:20260907T123500');
    expect(calIcsRes.text).toContain('DTEND:20260907T133500');
    expect(calIcsRes.text).not.toContain('DTEND:20260907T141000');
    // Tuesday 2-slot pre-lunch LINUX lab (P3-P4) ends at 13:35, not 14:10
    expect(calIcsRes.text).toContain('DTSTART:20260908T113500');
    expect(calIcsRes.text).toContain('DTEND:20260908T133500');
    expect(calIcsRes.text).not.toContain('DTEND:20260908T141000');

    // 8. Revert preserves courseOfferingId (even when populated) + Disrupt/Revert invalidate calendar cache + Publish updates Term.activeTimetableId
    const baseTt = await Timetable.findById(seeded.timetableId)
      .setOptions({ skipTenantScoping: true })
      .lean();

    // Warm calendar cache for Monday 2026-09-07, then apply a live disruption for FAC-BB -> cache must invalidate
    const preDisruptCal = await request(app)
      .get('/api/calendar/range?from=2026-09-07&to=2026-09-07&includeSessions=true')
      .set('Cookie', cookies)
      .expect(200);
    expect(
      preDisruptCal.body.data.days[0].sessions.some((s: any) => s.educatorCode === 'FAC-BB')
    ).toBe(true);

    await request(app)
      .post(`/api/timetables/${seeded.timetableId}/disrupt`)
      .set('Cookie', cookies)
      .send({
        scenario: 'FACULTY_ABSENCE',
        educatorId: 'FAC-BB',
        day: 1,
        reason: 'Calendar cache invalidation check',
      })
      .expect(200);

    const postDisruptCal = await request(app)
      .get('/api/calendar/range?from=2026-09-07&to=2026-09-07&includeSessions=true')
      .set('Cookie', cookies)
      .expect(200);
    expect(postDisruptCal.body.data.meta.cacheHit).toBe(false);
    expect(
      postDisruptCal.body.data.days[0].sessions.some((s: any) => s.educatorCode === 'FAC-BB')
    ).toBe(false);

    // Revert with populated object shapes on courseOfferingId and verify cache invalidates + warm-start keeps 60 sessions
    const populatedLikeSessions = baseTt!.sessions.map((s: any) => ({
      ...s,
      courseOfferingId: s.courseOfferingId ? { _id: s.courseOfferingId } : undefined,
    }));
    const revertRes = await request(app)
      .post(`/api/timetables/${seeded.timetableId}/revert`)
      .set('Cookie', cookies)
      .send({
        sessions: populatedLikeSessions,
        actionName: 'Restore baseline',
      })
      .expect(200);
    expect(revertRes.body.timetable.sessions).toHaveLength(60);
    const postRevertCal = await request(app)
      .get('/api/calendar/range?from=2026-09-07&to=2026-09-07&includeSessions=true')
      .set('Cookie', cookies)
      .expect(200);
    expect(postRevertCal.body.data.meta.cacheHit).toBe(false);
    expect(
      postRevertCal.body.data.days[0].sessions.some((s: any) => s.educatorCode === 'FAC-BB')
    ).toBe(true);

    const postRevertWarm = await buildSolveRequest(seeded.institutionId, {
      parentTimetableId: seeded.timetableId,
      incrementalMode: true,
    });
    expect(postRevertWarm.warmStartSessions).toHaveLength(60);

    const draftV2 = await Timetable.create({
      institutionId: seeded.institutionId,
      academicYear: 'JUL-DEC-2026',
      term: 'ODD',
      academicYearId: seeded.academicYearId,
      termId: seeded.termId,
      status: 'DRAFT',
      version: 99,
      sessions: baseTt!.sessions,
    });
    await request(app)
      .patch(`/api/timetables/${draftV2._id.toString()}/publish`)
      .set('Cookie', cookies)
      .expect(200);
    const updatedTerm = await Term.findById(seeded.termId)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(updatedTerm?.activeTimetableId?.toString()).toBe(draftV2._id.toString());
  });
});
