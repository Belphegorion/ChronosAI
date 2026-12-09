import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { readXlsxWorkbook } from '../src/utils/xlsxCodec.js';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  AcademicYear,
  CalendarEvent,
  Cohort,
  Course,
  CourseOffering,
  Department,
  Educator,
  ExamTimetable,
  Institution,
  Program,
  Term,
  Timetable,
  User,
  Venue,
  VenueType,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

describe('Feature 1: Year-Round Academic Calendar, Working Week, Teaching Compliance & Exam Timetable APIs', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5012,
    MONGODB_URI:
      process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_calendar_feature1',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-calendar-access-secret-32-chars!!',
    JWT_REFRESH_SECRET: 'test-calendar-refresh-secret-32-chars!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let instId: string;
  let adminUserId: string;
  let adminToken: string;
  let cohortAId: string;
  let cohortBId: string;
  let educator1Id: string;
  let course1Id: string;
  let course2Id: string;
  let venue1Id: string;
  let timetableId: string;

  async function seedFixture() {
    const inst = await Institution.create({
      name: 'Vanguard Institute of Technology',
      code: 'VIT',
      slug: `vit-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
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
          { day: 6, mode: 'HALF_DAY', maxSlotCount: 3 },
          { day: 7, mode: 'HOLIDAY' },
        ],
        halfDays: [{ day: 6, maxSlotCount: 3 }],
        halfDayTeachingWeight: 0.5,
        alternatingWeeks: {
          enabled: true,
          affectedDay: 6,
          pattern: 'SECOND_FOURTH_OFF',
          offWeeksOfMonth: [2, 4],
        },
        regulatoryPreset: 'UGC_AICTE_INDIA',
        dayOrderMode: false,
        dayOrderCount: 5,
      },
    });
    instId = inst._id.toString();

    const user = await User.create({
      institutionId: inst._id,
      email: 'admin@vit.edu',
      passwordHash: 'hash-placeholder',
      name: 'Dr. Dean Admin',
      role: 'ADMIN',
      status: 'ACTIVE',
      mustChangePassword: false,
    });
    adminUserId = user._id.toString();
    adminToken = signAccessToken(
      {
        userId: adminUserId,
        institutionId: instId,
        role: 'ADMIN',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    const dept = await Department.create({
      institutionId: inst._id,
      name: 'Computer Science',
      code: 'CSE',
    });

    const prog = await Program.create({
      institutionId: inst._id,
      departmentId: dept._id,
      name: 'B.Tech CSE',
      code: 'BTCSE',
      durationYears: 4,
    });

    const vType = await VenueType.create({
      institutionId: inst._id,
      code: 'LH',
      name: 'Lecture Hall',
    });

    const [v1, v2] = await Venue.create([
      {
        institutionId: inst._id,
        code: 'LH-101',
        name: 'Hall 101',
        building: 'Academic A',
        floor: 1,
        capacity: 70,
        venueTypeId: vType._id,
      },
      {
        institutionId: inst._id,
        code: 'LH-102',
        name: 'Hall 102',
        building: 'Academic A',
        floor: 1,
        capacity: 70,
        venueTypeId: vType._id,
      },
    ]);
    venue1Id = v1._id.toString();

    const [cA, cB] = await Cohort.create([
      {
        institutionId: inst._id,
        programId: prog._id,
        departmentId: dept._id,
        code: 'CSE-3A',
        name: 'CSE Sem 3 Section A',
        academicYear: 2,
        semester: 3,
        section: 'A',
        headcount: 60,
      },
      {
        institutionId: inst._id,
        programId: prog._id,
        departmentId: dept._id,
        code: 'CSE-3B',
        name: 'CSE Sem 3 Section B',
        academicYear: 2,
        semester: 3,
        section: 'B',
        headcount: 60,
      },
    ]);
    cohortAId = cA._id.toString();
    cohortBId = cB._id.toString();

    const [e1, e2] = await Educator.create([
      {
        institutionId: inst._id,
        departmentId: dept._id,
        employeeCode: 'FAC-101',
        name: 'Prof. Asha Nair',
      },
      {
        institutionId: inst._id,
        departmentId: dept._id,
        employeeCode: 'FAC-102',
        name: 'Prof. Vikram Rao',
      },
    ]);
    educator1Id = e1._id.toString();

    const [cr1, cr2] = await Course.create([
      {
        institutionId: inst._id,
        departmentId: dept._id,
        code: 'CS301',
        name: 'Data Structures',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
      },
      {
        institutionId: inst._id,
        departmentId: dept._id,
        code: 'CS302',
        name: 'Operating Systems',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
      },
    ]);
    course1Id = cr1._id.toString();
    course2Id = cr2._id.toString();

    const [off1, off2, off3] = await CourseOffering.create([
      {
        institutionId: inst._id,
        courseId: cr1._id,
        cohortId: cA._id,
        educatorId: e1._id,
        sessionsPerWeek: 2,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vType._id,
      },
      {
        institutionId: inst._id,
        courseId: cr2._id,
        cohortId: cA._id,
        educatorId: e2._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vType._id,
      },
      {
        institutionId: inst._id,
        courseId: cr1._id,
        cohortId: cB._id,
        educatorId: e1._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vType._id,
      },
    ]);

    const tt = await Timetable.create({
      institutionId: inst._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 1,
      publishedAt: new Date(),
      sessions: [
        {
          courseOfferingId: off1._id,
          courseId: cr1._id,
          cohortId: cA._id,
          educatorId: e1._id,
          venueId: v1._id,
          day: 1,
          slot: 0,
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          courseOfferingId: off2._id,
          courseId: cr2._id,
          cohortId: cA._id,
          educatorId: e2._id,
          venueId: v2._id,
          day: 6,
          slot: 1,
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          courseOfferingId: off1._id,
          courseId: cr1._id,
          cohortId: cA._id,
          educatorId: e1._id,
          venueId: v1._id,
          day: 6,
          slot: 4, // slot 4 exceeds half-day cap 3 on Saturdays!
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          courseOfferingId: off3._id,
          courseId: cr1._id,
          cohortId: cB._id,
          educatorId: e1._id,
          venueId: v1._id,
          day: 3,
          slot: 2,
          duration: 1,
          sessionType: 'LECTURE',
        },
      ],
    });
    timetableId = tt._id.toString();
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await Promise.all(
      Object.values(mongoose.models).map((m) => m.collection.deleteMany({}).catch(() => undefined))
    );
    await seedFixture();
  });

  it('enforces single active AcademicYear and rejects overlapping Terms with 409', async () => {
    const y1Res = await request(app)
      .post('/api/v1/calendar/academic-years')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '2026-2027',
        startDateKey: '2026-07-01',
        endDateKey: '2027-06-30',
        status: 'ACTIVE',
        minTeachingDays: 180,
      });
    expect(y1Res.status).toBe(201);
    const y1Id = y1Res.body.data._id;

    const y2Res = await request(app)
      .post('/api/v1/calendar/academic-years')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '2027-2028',
        startDateKey: '2027-07-01',
        endDateKey: '2028-06-30',
        status: 'DRAFT',
        minTeachingDays: 180,
      });
    expect(y2Res.status).toBe(201);
    const y2Id = y2Res.body.data._id;

    // Cannot delete ACTIVE academic year
    const delActive = await request(app)
      .delete(`/api/v1/calendar/academic-years/${y1Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delActive.status).toBe(409);

    // Activating y2 archives y1
    const actRes = await request(app)
      .post(`/api/v1/calendar/academic-years/${y2Id}/activate`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(actRes.status).toBe(200);
    const listY = await request(app)
      .get('/api/v1/calendar/academic-years')
      .set('Authorization', `Bearer ${adminToken}`);
    const statuses = Object.fromEntries(listY.body.data.map((y: any) => [y.name, y.status]));
    expect(statuses['2026-2027']).toBe('ARCHIVED');
    expect(statuses['2027-2028']).toBe('ACTIVE');

    // Create Term inside y1
    const t1 = await request(app)
      .post('/api/v1/calendar/terms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: y1Id,
        name: 'Odd Semester 2026',
        code: 'ODD26',
        type: 'ODD',
        startDateKey: '2026-07-15',
        endDateKey: '2026-12-10',
        status: 'ACTIVE',
        minTeachingDays: 90,
        minTeachingWeeks: 15,
      });
    expect(t1.status).toBe(201);

    // Overlapping Term is rejected with 409
    const tOverlap = await request(app)
      .post('/api/v1/calendar/terms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: y1Id,
        name: 'Even Overlap',
        code: 'EVEN26',
        type: 'EVEN',
        startDateKey: '2026-12-01',
        endDateKey: '2027-04-30',
        minTeachingDays: 90,
      });
    expect(tOverlap.status).toBe(409);

    // Term outside year bounds is rejected with 400
    const tOut = await request(app)
      .post('/api/v1/calendar/terms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: y1Id,
        name: 'Future Out',
        code: 'OUT',
        type: 'SUMMER',
        startDateKey: '2027-06-25',
        endDateKey: '2027-07-20',
      });
    expect(tOut.status).toBe(400);
  });

  it('projects 2nd & 4th Saturday off, Half-Days, Compensatory Saturday -> Monday, Recurrence, Leap Year & Year Boundary, plus cache hit & invalidation', async () => {
    const year = await AcademicYear.create({
      institutionId: instId,
      name: '2026-2028-SPAN',
      startDateKey: '2026-08-01',
      endDateKey: '2028-03-31',
      status: 'ACTIVE',
      minTeachingDays: 180,
    });

    // August 2026 Saturdays:
    // Aug 1 = 1st Sat (WORKING_HALF, weight 0.5, max 3 slots -> slot 1 runs, slot 4 clipped!)
    // Aug 8 = 2nd Sat (ALTERNATING_OFF)
    // Aug 15 = 3rd Sat (also Independence Day HOLIDAY)
    // Aug 22 = 4th Sat (ALTERNATING_OFF)
    // Aug 29 = 5th Sat (WORKING_HALF)
    const evHoliday = await request(app)
      .post('/api/v1/calendar/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        title: 'Independence Day',
        type: 'HOLIDAY',
        startDateKey: '2026-08-15',
        endDateKey: '2026-08-15',
        scope: 'INSTITUTE',
      });
    expect(evHoliday.status).toBe(201);

    // Make Aug 22 (4th Sat off) a Compensatory Working Day following Monday's timetable!
    const evComp = await request(app)
      .post('/api/v1/calendar/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        title: 'Make-up Working Saturday',
        type: 'COMPENSATORY_DAY',
        startDateKey: '2026-08-22',
        endDateKey: '2026-08-22',
        scope: 'INSTITUTE',
        overrideConfig: { followDayOfWeek: 1 },
      });
    expect(evComp.status).toBe(201);

    // Recurring yearly event across leap year Feb 29, 2028
    const evLeap = await request(app)
      .post('/api/v1/calendar/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        title: 'Leap Day Symposium',
        type: 'INSTITUTE_EVENT',
        affectsTeaching: false,
        startDateKey: '2028-02-29',
        endDateKey: '2028-02-29',
        recurrence: { freq: 'YEARLY_FIXED', interval: 1 },
      });
    expect(evLeap.status).toBe(201);

    const augRes1 = await request(app)
      .get('/api/v1/calendar/range?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(augRes1.status).toBe(200);
    expect(augRes1.body.data.meta.cacheHit).toBe(false);

    // Second request must hit cache
    const augRes2 = await request(app)
      .get('/api/v1/calendar/range?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(augRes2.status).toBe(200);
    expect(augRes2.body.data.meta.cacheHit).toBe(true);

    const byDate = Object.fromEntries(
      augRes1.body.data.days.map((d: any) => [d.dateKey, d])
    );

    // 1st Sat: half-day weight 0.5, slot 1 runs, slot 4 clipped
    expect(byDate['2026-08-01'].classification).toBe('WORKING_HALF');
    expect(byDate['2026-08-01'].isHalfDay).toBe(true);
    expect(byDate['2026-08-01'].teachingWeight).toBe(0.5);
    expect(byDate['2026-08-01'].sessions.map((s: any) => s.slot)).toEqual([1]);

    // 2nd Sat: off
    expect(byDate['2026-08-08'].classification).toBe('ALTERNATING_OFF');
    expect(byDate['2026-08-08'].isWorkingDay).toBe(false);
    expect(byDate['2026-08-08'].sessions).toHaveLength(0);

    // 3rd Sat: Independence Day Holiday
    expect(byDate['2026-08-15'].classification).toBe('HOLIDAY');
    expect(byDate['2026-08-15'].isWorkingDay).toBe(false);

    // 4th Sat: overridden by COMPENSATORY_DAY following Monday (day 1)
    expect(byDate['2026-08-22'].classification).toBe('COMPENSATORY');
    expect(byDate['2026-08-22'].isWorkingDay).toBe(true);
    expect(byDate['2026-08-22'].effectiveTemplateDay).toBe(1);
    expect(byDate['2026-08-22'].sessions.some((s: any) => s.courseCode === 'CS301' && s.slot === 0)).toBe(
      true
    );

    // Adding a holiday invalidates cache and leaves base Timetable untouched!
    const newHoliday = await request(app)
      .post('/api/v1/calendar/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        title: 'Mid-August College Day',
        type: 'HOLIDAY',
        startDateKey: '2026-08-10',
        endDateKey: '2026-08-10',
      });
    expect(newHoliday.status).toBe(201);

    const augRes3 = await request(app)
      .get('/api/v1/calendar/range?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(augRes3.body.data.meta.cacheHit).toBe(false);
    const updatedDay = augRes3.body.data.days.find((d: any) => d.dateKey === '2026-08-10');
    expect(updatedDay.classification).toBe('HOLIDAY');
    expect(updatedDay.cancelledSessions.length).toBeGreaterThan(0);

    // Base timetable untouched
    const ttAfter = await Timetable.findById(timetableId)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(ttAfter?.sessions).toHaveLength(4);

    // Year boundary + Leap Year checks
    const leapBoundaryRes = await request(app)
      .get('/api/v1/calendar/range?from=2028-02-27&to=2028-03-02')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(leapBoundaryRes.status).toBe(200);
    const feb29 = leapBoundaryRes.body.data.days.find((d: any) => d.dateKey === '2028-02-29');
    expect(feb29).toBeDefined();
    expect(feb29.events.some((e: any) => e.title === 'Leap Day Symposium')).toBe(true);
  });

  it('freezes Day-Order index on holidays and resumes cleanly on next working day', async () => {
    await Institution.updateOne(
      { _id: instId },
      { $set: { 'workingWeekConfig.dayOrderMode': true, 'workingWeekConfig.dayOrderCount': 5 } }
    );
    const year = await AcademicYear.create({
      institutionId: instId,
      name: '2026-DO',
      startDateKey: '2026-09-01',
      endDateKey: '2026-12-31',
      status: 'ACTIVE',
    });
    await Term.create({
      institutionId: instId,
      academicYearId: year._id,
      name: 'Sep Term',
      code: 'SEP26',
      type: 'ODD',
      startDateKey: '2026-09-07',
      endDateKey: '2026-12-20',
      dayOrderStartIndex: 1,
    });
    // Sep 8 (Tuesday) is Holiday; Sep 7 (Mon)=DO1, Sep 8=HOLIDAY(none), Sep 9 (Wed)=DO2!
    await CalendarEvent.create({
      institutionId: instId,
      academicYearId: year._id,
      title: 'College Foundation Holiday',
      type: 'HOLIDAY',
      startDateKey: '2026-09-08',
      endDateKey: '2026-09-08',
    });

    const res = await request(app)
      .get('/api/v1/calendar/range?from=2026-09-07&to=2026-09-10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const map = Object.fromEntries(res.body.data.days.map((d: any) => [d.dateKey, d]));
    expect(map['2026-09-07'].dayOrderIndex).toBe(1);
    expect(map['2026-09-08'].dayOrderIndex).toBeUndefined();
    expect(map['2026-09-09'].dayOrderIndex).toBe(2);
    expect(map['2026-09-10'].dayOrderIndex).toBe(3);
  });

  it('evaluates teaching compliance shortfall and ranks alternating Saturdays for compensatory make-up', async () => {
    const year = await AcademicYear.create({
      institutionId: instId,
      name: '2026-COMP',
      startDateKey: '2026-08-01',
      endDateKey: '2026-08-31',
      status: 'ACTIVE',
      minTeachingDays: 25,
    });
    const term = await Term.create({
      institutionId: instId,
      academicYearId: year._id,
      name: 'Short Term',
      code: 'SHORT',
      type: 'ODD',
      startDateKey: '2026-08-01',
      endDateKey: '2026-08-31',
      status: 'ACTIVE',
      minTeachingDays: 25,
      minTeachingWeeks: 4,
    });

    const compRes = await request(app)
      .get(`/api/v1/calendar/teaching-summary?academicYearId=${year._id}&termId=${term._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(compRes.status).toBe(200);
    const report = compRes.body.data;
    expect(report.halfDayTeachingWeight).toBe(0.5);
    expect(report.dayCounts.shortfallDays).toBeGreaterThan(0);
    expect(report.dayCounts.compliant).toBe(false);
    expect(report.compensatorySuggestions.length).toBeGreaterThan(0);
    // Highest ranked candidates must be ALTERNATING_OFF Saturdays (e.g. 2026-08-08, 2026-08-22)
    expect(report.compensatorySuggestions[0].currentClassification).toBe('ALTERNATING_OFF');
    expect(report.cohorts.length).toBeGreaterThan(0);
    expect(report.courses.length).toBeGreaterThan(0);
    expect(report.educators.length).toBeGreaterThan(0);
  });

  it('auto-arranges Exam Timetable, blocks conflicting manual clashes with 422, and suspends regular classes on publish', async () => {
    const year = await AcademicYear.create({
      institutionId: instId,
      name: '2026-EXAM',
      startDateKey: '2026-10-01',
      endDateKey: '2026-12-31',
      status: 'ACTIVE',
    });

    // Auto-arrange MID_SEM across cohortA & cohortB
    const autoRes = await request(app)
      .post('/api/v1/calendar/exam-timetables/auto-arrange')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        name: 'Mid-Sem October 2026',
        examType: 'MID_SEM',
        startDateKey: '2026-10-12',
        endDateKey: '2026-10-17',
        cohortIds: [cohortAId, cohortBId],
        maxExamsPerCohortPerDay: 1,
        suspendRegularClasses: true,
        blackoutVenues: true,
        blackoutEducators: true,
      });
    expect(autoRes.status).toBe(201);
    expect(autoRes.body.validation.valid).toBe(true);
    expect(autoRes.body.data.entries.length).toBe(2); // CS301 + CS302
    const examId = autoRes.body.data._id;

    // Publish -> syncs EXAM CalendarEvent, suspends regular classes & blackouts venues/educators
    const pubRes = await request(app)
      .post(`/api/v1/calendar/exam-timetables/${examId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.status).toBe('PUBLISHED');
    expect(pubRes.body.data.calendarEventId).toBeTruthy();

    const examRange = await request(app)
      .get('/api/v1/calendar/range?from=2026-10-12&to=2026-10-14')
      .set('Authorization', `Bearer ${adminToken}`);
    const oct12 = examRange.body.data.days.find((d: any) => d.dateKey === '2026-10-12');
    expect(oct12.classification).toBe('EXAM');
    expect(oct12.sessions).toHaveLength(0); // regular classes suspended
    expect(oct12.cancelledSessions.length).toBeGreaterThan(0);

    // Clashing manual exam entry is rejected on publish with 422
    const clashDraft = await request(app)
      .post('/api/v1/calendar/exam-timetables')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        name: 'Clashing Draft',
        examType: 'INTERNAL',
        startDateKey: '2026-11-02',
        endDateKey: '2026-11-05',
        entries: [
          {
            dateKey: '2026-11-02',
            startTime: '10:00',
            endTime: '12:00',
            courseId: course1Id,
            courseCode: 'CS301',
            courseName: 'Data Structures',
            cohortIds: [cohortAId],
            venueIds: [venue1Id],
            invigilatorIds: [educator1Id],
          },
          {
            dateKey: '2026-11-02',
            startTime: '11:00',
            endTime: '13:00',
            courseId: course2Id,
            courseCode: 'CS302',
            courseName: 'Operating Systems',
            cohortIds: [cohortAId], // cohort clash!
            venueIds: [venue1Id], // venue clash!
            invigilatorIds: [educator1Id], // invigilator clash!
          },
        ],
      });
    expect(clashDraft.status).toBe(201);
    expect(clashDraft.body.validation.valid).toBe(false);
    expect(clashDraft.body.validation.issues.map((i: any) => i.code)).toEqual(
      expect.arrayContaining(['COHORT_CLASH', 'VENUE_CLASH', 'INVIGILATOR_CLASH'])
    );

    const clashPub = await request(app)
      .post(`/api/v1/calendar/exam-timetables/${clashDraft.body.data._id}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(clashPub.status).toBe(422);
  });

  it('previews regional holiday suggestions without silent persistence and parses CSV/ICS bulk calendar imports', async () => {
    const year = await AcademicYear.create({
      institutionId: instId,
      name: '2026-SUG',
      startDateKey: '2026-01-01',
      endDateKey: '2026-12-31',
      status: 'ACTIVE',
    });

    const sugRes = await request(app)
      .get('/api/v1/calendar/holidays/suggest?packCode=IN_NATIONAL&startDateKey=2026-01-01&endDateKey=2026-12-31')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sugRes.status).toBe(200);
    expect(sugRes.body.data.candidates.some((c: any) => c.title === 'Republic Day' && c.startDateKey === '2026-01-26')).toBe(
      true
    );
    expect(
      sugRes.body.data.candidates.every((c: any) => c.confirmationStatus === 'PENDING_REVIEW')
    ).toBe(true);
    // Must NOT persist silently!
    expect(
      await CalendarEvent.countDocuments({ institutionId: instId }).setOptions({
        skipTenantScoping: true,
      })
    ).toBe(0);

    // Bulk ICS preview (RFC 5545 exclusive DTEND;VALUE=DATE:20260127 -> inclusive 2026-01-26!)
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'SUMMARY:Republic Day',
      'DTSTART;VALUE=DATE:20260126',
      'DTEND;VALUE=DATE:20260127',
      'CATEGORIES:HOLIDAY',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const icsPreview = await request(app)
      .post('/api/v1/calendar/events/import/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from(ics, 'utf8'), 'holidays.ics');
    expect(icsPreview.status).toBe(200);
    expect(icsPreview.body.data.format).toBe('ICS');
    expect(icsPreview.body.data.items[0].startDateKey).toBe('2026-01-26');
    expect(icsPreview.body.data.items[0].endDateKey).toBe('2026-01-26');

    const commitRes = await request(app)
      .post('/api/v1/calendar/events/import/commit')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        academicYearId: year._id.toString(),
        source: 'IMPORT',
        items: icsPreview.body.data.items,
      });
    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.insertedCount).toBe(1);
  });

  it('exports Calendar PDF/XLSX/ICS and Exam Datesheet with college logo AND no-logo fallback, and enforces tenant isolation', async () => {
    const year = await AcademicYear.create({
      institutionId: instId,
      name: '2026-EXP',
      startDateKey: '2026-08-01',
      endDateKey: '2026-08-31',
      status: 'ACTIVE',
    });

    // Export WITHOUT logo (fallback)
    const pdfNoLogo = await request(app)
      .get('/api/v1/exports/calendar/pdf?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pdfNoLogo.status).toBe(200);
    expect(pdfNoLogo.headers['content-type']).toContain('application/pdf');
    expect(pdfNoLogo.body.slice(0, 4).toString('utf8')).toBe('%PDF');

    // Attach valid base64 PNG logo & verify PDF + XLSX export
    const pngBuf = await sharp({
      create: { width: 16, height: 16, channels: 4, background: { r: 10, g: 50, b: 140, alpha: 1 } },
    })
      .png()
      .toBuffer();
    await Institution.updateOne(
      { _id: instId },
      { $set: { logoUrl: `data:image/png;base64,${pngBuf.toString('base64')}` } }
    );

    const pdfWithLogo = await request(app)
      .get(`/api/v1/exports/calendar/pdf?from=2026-08-01&to=2026-08-31&cohortId=${cohortAId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pdfWithLogo.status).toBe(200);
    expect(pdfWithLogo.body.slice(0, 4).toString('utf8')).toBe('%PDF');
    expect(pdfWithLogo.body.length).toBeGreaterThan(pdfNoLogo.body.length);

    const xlsxRes = await request(app)
      .get('/api/v1/exports/calendar/xlsx?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    const wb = readXlsxWorkbook(xlsxRes.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(
      expect.arrayContaining(['Calendar Overview', 'Teaching Compliance', 'Dated Schedule'])
    );

    const icsRes = await request(app)
      .get(`/api/v1/exports/calendar/ics?from=2026-08-01&to=2026-08-07&educatorId=${educator1Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(icsRes.status).toBe(200);
    expect(icsRes.text).toContain('BEGIN:VCALENDAR');
    expect(icsRes.text).toContain('CS301');

    // Exam Datesheet export
    const examDoc = await ExamTimetable.create({
      institutionId: instId,
      academicYearId: year._id,
      name: 'August Unit Test',
      examType: 'INTERNAL',
      startDateKey: '2026-08-18',
      endDateKey: '2026-08-19',
      entries: [
        {
          dateKey: '2026-08-18',
          startTime: '10:00',
          endTime: '12:00',
          courseCode: 'CS301',
          courseName: 'Data Structures',
          cohortIds: [cohortAId],
          venueIds: [venue1Id],
          invigilatorIds: [educator1Id],
          examType: 'INTERNAL',
        },
      ],
    });
    const examPdf = await request(app)
      .get(`/api/v1/exports/exam-timetable/pdf?examTimetableId=${examDoc._id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(examPdf.status).toBe(200);
    expect(examPdf.body.slice(0, 4).toString('utf8')).toBe('%PDF');

    // Cross-tenant isolation check
    const tenantB = await Institution.create({
      name: 'Other University',
      code: 'OTH',
      slug: `oth-${Date.now()}`,
    });
    const tokenB = signAccessToken(
      { userId: new mongoose.Types.ObjectId().toString(), institutionId: tenantB._id.toString(), role: 'ADMIN' },
      testConfig.JWT_ACCESS_SECRET
    );
    const listB = await request(app)
      .get('/api/v1/calendar/academic-years')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data).toHaveLength(0);

    const getExamB = await request(app)
      .get(`/api/v1/calendar/exam-timetables/${examDoc._id}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(getExamB.status).toBe(404);
  });
});
