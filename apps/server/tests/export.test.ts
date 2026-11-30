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
  Timetable,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

describe('Multi-Class Export Endpoints (/api/exports/*)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5006,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_export',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-export-access-secret-at-least-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-export-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institutionA: any;
  let institutionB: any;
  let adminA: any;
  let adminB: any;
  let tokenAdminA: string;
  let tokenAdminB: string;

  let cohortA1: any;
  let cohortA2: any;
  let courseAlgo: any;
  let educatorRao: any;
  let venueLH101: any;
  let timetableA: any;
  let timetableB: any;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await mongoose.connection.close();
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }

    // 1. Setup Tenant A
    institutionA = await Institution.create({
      name: 'Apex Institute of Technology',
      code: 'AIT',
      slug: 'ait',
      timezone: 'Asia/Kolkata',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
      signatories: [
        { role: 'Timetable Incharge', name: 'Dr. S. Raman', title: 'Associate Professor' },
        { role: 'Head of Department', name: 'Dr. P. Sharma', title: 'Professor & HOD' },
        { role: 'Dean of Academic Affairs', name: 'Dr. A. P. J. Abdul Kalam', title: 'Dean of Academics' },
      ],
      onboarding: { status: 'complete' },
    });

    adminA = await User.create({
      institutionId: institutionA._id,
      email: 'admin@ait.edu',
      passwordHash: 'hash-admin-a',
      name: 'Dr. A. P. J. Abdul Kalam',
      role: 'ADMIN',
      emailVerified: true,
    });

    tokenAdminA = signAccessToken(
      {
        userId: adminA._id.toString(),
        institutionId: institutionA._id.toString(),
        role: adminA.role,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // 2. Setup Tenant B
    institutionB = await Institution.create({
      name: 'Bravo University of Technology',
      code: 'BUT',
      slug: 'but',
      timezone: 'UTC',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '08:30',
        slotMinutes: 50,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 3, minutes: 45, label: 'Midday Recess' }],
      },
      onboarding: { status: 'complete' },
    });

    adminB = await User.create({
      institutionId: institutionB._id,
      email: 'admin@but.edu',
      passwordHash: 'hash-admin-b',
      name: 'Prof. Bravo Admin',
      role: 'ADMIN',
      emailVerified: true,
    });

    tokenAdminB = signAccessToken(
      {
        userId: adminB._id.toString(),
        institutionId: institutionB._id.toString(),
        role: adminB.role,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // 3. Academic Entities for Tenant A
    const deptA = await Department.create({
      institutionId: institutionA._id,
      name: 'Computer Science and Engineering',
      code: 'CSE',
    });

    const progA = await Program.create({
      institutionId: institutionA._id,
      departmentId: deptA._id,
      name: 'Bachelor of Technology in CSE',
      code: 'BTECH-CSE',
    });

    cohortA1 = await Cohort.create({
      institutionId: institutionA._id,
      programId: progA._id,
      departmentId: deptA._id,
      code: 'CSE-3A',
      name: 'B.Tech CSE Year 3 Section A',
      academicYear: 3,
      semester: 5,
      section: 'A',
      headcount: 60,
      advisorName: 'Dr. S. Raman',
    });

    cohortA2 = await Cohort.create({
      institutionId: institutionA._id,
      programId: progA._id,
      departmentId: deptA._id,
      code: 'CSE-3B',
      name: 'B.Tech CSE Year 3 Section B',
      academicYear: 3,
      semester: 5,
      section: 'B',
      headcount: 58,
      advisorName: 'Dr. P. Sharma',
    });

    const vType = await VenueType.create({
      institutionId: institutionA._id,
      code: 'LEC-HALL',
      name: 'Lecture Hall',
      isSpecialized: false,
    });

    venueLH101 = await Venue.create({
      institutionId: institutionA._id,
      venueTypeId: vType._id,
      name: 'Turing Lecture Hall',
      code: 'LH-101',
      building: 'Main Block',
      capacity: 70,
    });

    educatorRao = await Educator.create({
      institutionId: institutionA._id,
      departmentId: deptA._id,
      name: 'Prof. A. Rao',
      email: 'rao@ait.edu',
      employeeCode: 'FAC-01',
      designation: 'Professor',
      maxWeeklyHours: 16,
    });

    courseAlgo = await Course.create({
      institutionId: institutionA._id,
      departmentId: deptA._id,
      code: 'CS301',
      name: 'Design & Analysis of Algorithms',
      credits: 4,
    });

    // 4. Timetable for Tenant A
    timetableA = await Timetable.create({
      institutionId: institutionA._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 1,
      sessions: [
        {
          courseId: courseAlgo._id,
          cohortId: cohortA1._id,
          educatorId: educatorRao._id,
          venueId: venueLH101._id,
          day: 1, // Monday
          slot: 0, // Period 1 (09:00 - 10:00)
          duration: 1,
          sessionType: 'LECTURE',
        },
        {
          courseId: courseAlgo._id,
          cohortId: cohortA1._id,
          educatorId: educatorRao._id,
          venueId: venueLH101._id,
          day: 2, // Tuesday
          slot: 4, // Period 5 (14:00 - 15:00, after lunch)
          duration: 2, // 2-hr practical
          sessionType: 'PRACTICAL',
        },
        {
          courseId: courseAlgo._id,
          cohortId: cohortA2._id,
          educatorId: educatorRao._id,
          venueId: venueLH101._id,
          day: 3, // Wednesday
          slot: 1, // Period 2 (10:00 - 11:00)
          duration: 1,
          sessionType: 'LECTURE',
        },
      ],
      metrics: {
        solverStatus: 'OPTIMAL',
        solveTimeMs: 120,
        objectiveValue: 42.0,
      },
    });

    // 5. Timetable for Tenant B
    timetableB = await Timetable.create({
      institutionId: institutionB._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 1,
      sessions: [],
      metrics: {
        solverStatus: 'FEASIBLE',
        solveTimeMs: 80,
      },
    });
  });

  describe('Vector PDF Wall Charts (/api/exports/pdf/wall-charts)', () => {
    it('generates and streams publication-ready vector A4 landscape PDF wall charts', async () => {
      const res = await request(app)
        .get(`/api/exports/pdf/wall-charts?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(200);

      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toContain('attachment; filename=');
      expect(res.headers['content-disposition']).toContain('.pdf');

      // Assert vector PDF header bytes: %PDF-
      const buffer = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text || '');
      expect(buffer.length).toBeGreaterThan(500);
      expect(buffer.toString('utf8', 0, 5)).toBe('%PDF-');
    });

    it('generates PDF wall charts cleanly across high-density dimensions (10 slots + 2 breaks)', async () => {
      // Configure high-density 10 slots and 2 breaks
      await Institution.findByIdAndUpdate(institutionA._id, {
        $set: {
          timeConfig: {
            days: [1, 2, 3, 4, 5, 6],
            dayStart: '08:00',
            slotMinutes: 45,
            slotsPerDay: 10,
            breaks: [
              { afterSlot: 0, minutes: 15, label: 'Assembly' },
              { afterSlot: 4, minutes: 30, label: 'Mid-Day Lunch' },
            ],
          },
        },
      });

      const res = await request(app)
        .get(`/api/exports/pdf/wall-charts?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(200);

      expect(res.headers['content-type']).toBe('application/pdf');
      const buffer = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text || '');
      expect(buffer.length).toBeGreaterThan(1000);
      expect(buffer.toString('utf8', 0, 5)).toBe('%PDF-');
    });

    it('returns 400 when timetableId is missing or invalid', async () => {
      const res1 = await request(app)
        .get('/api/exports/pdf/wall-charts')
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(400);

      expect(res1.body.title).toContain('Invalid or Missing Timetable ID');

      const res2 = await request(app)
        .get('/api/exports/pdf/wall-charts?timetableId=invalid-id')
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(400);

      expect(res2.body.status).toBe(400);
    });

    it('enforces IDOR: returns 404 when accessing another tenant timetable', async () => {
      const res = await request(app)
        .get(`/api/exports/pdf/wall-charts?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminB}`]) // Tenant B requesting Tenant A timetable
        .expect(404);

      expect(res.body.status).toBe(404);
      expect(res.body.title).toBe('Timetable Not Found');
    });
  });

  describe('Master CSV Spreadsheet (/api/exports/csv/master)', () => {
    it('streams consolidated UTF-8 BOM CSV with required columns and dynamic times', async () => {
      const res = await request(app)
        .get(`/api/exports/csv/master?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('attachment; filename=');
      expect(res.headers['content-disposition']).toContain('.csv');

      const text = res.text;
      // Assert UTF-8 BOM (\uFEFF)
      expect(text.charCodeAt(0)).toBe(0xfeff);

      const cleanText = text.slice(1);
      const lines = cleanText.split('\r\n');

      // Required Columns: CohortCode,CohortName,Day,Period,StartTime,EndTime,CourseCode,CourseName,EducatorName,VenueCode
      expect(lines[0]).toBe(
        'CohortCode,CohortName,Day,Period,StartTime,EndTime,CourseCode,CourseName,EducatorName,VenueCode'
      );

      // Verify row entries
      expect(cleanText).toContain('CSE-3A');
      expect(cleanText).toContain('B.Tech CSE Year 3 Section A');
      expect(cleanText).toContain('Monday');
      expect(cleanText).toContain('09:00');
      expect(cleanText).toContain('10:00');
      expect(cleanText).toContain('CS301');
      expect(cleanText).toContain('Design & Analysis of Algorithms');
      expect(cleanText).toContain('Prof. A. Rao');
      expect(cleanText).toContain('LH-101');

      // Verify 2-hour practical session on Tuesday starts at 14:00 (Period 5) and ends at 16:00
      expect(cleanText).toContain('Tuesday');
      expect(cleanText).toContain('14:00');
      expect(cleanText).toContain('16:00');
    });

    it('enforces IDOR: returns 404 when Tenant B requests Tenant A master CSV', async () => {
      const res = await request(app)
        .get(`/api/exports/csv/master?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminB}`])
        .expect(404);

      expect(res.body.status).toBe(404);
    });
  });

  describe('Single-Cohort CSV (/api/exports/csv/cohort/:cohortId)', () => {
    it('streams targeted single-cohort UTF-8 BOM CSV', async () => {
      const res = await request(app)
        .get(`/api/exports/csv/cohort/${cohortA1._id}?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain(`CSE-3A`);

      const text = res.text;
      expect(text.charCodeAt(0)).toBe(0xfeff);

      const cleanText = text.slice(1);
      expect(cleanText).toContain('CSE-3A');
      expect(cleanText).not.toContain('CSE-3B'); // Only includes cohortA1
    });

    it('streams targeted single-cohort CSV when queried by natural cohort code', async () => {
      const res = await request(app)
        .get(`/api/exports/csv/cohort/${cohortA1.code}?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(200);

      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain(`CSE-3A`);
      expect(res.text.charCodeAt(0)).toBe(0xfeff);
      expect(res.text).toContain('CSE-3A');
    });

    it('returns 404 when cohortId belongs to another tenant', async () => {
      const res = await request(app)
        .get(`/api/exports/csv/cohort/${cohortA1._id}?timetableId=${timetableB._id}`)
        .set('Cookie', [`accessToken=${tokenAdminB}`])
        .expect(404);

      expect(res.body.status).toBe(404);
    });

    it('returns 400 for malformed cohortId', async () => {
      const res = await request(app)
        .get(`/api/exports/csv/cohort/malformed-id?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(400);

      expect(res.body.title).toContain('Invalid Cohort ID');
    });
  });

  describe('Structured JSON Archive (/api/exports/json)', () => {
    it('streams structured JSON archive of timetable, cohorts, and metadata', async () => {
      const res = await request(app)
        .get(`/api/exports/json?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(200);

      expect(res.headers['content-type']).toContain('application/json');
      expect(res.headers['content-disposition']).toContain('.json');

      const data = res.body;
      expect(data.institution.name).toBe('Apex Institute of Technology');
      expect(data.institution.code).toBe('AIT');
      expect(data.timetable.academicYear).toBe('2026-2027');
      expect(data.timetable.status).toBe('PUBLISHED');
      expect(data.cohorts.length).toBe(2);
      expect(data.sessions.length).toBe(3);

      const session1 = data.sessions[0];
      expect(session1.courseCode).toBe('CS301');
      expect(session1.educatorName).toBe('Prof. A. Rao');
      expect(session1.venueCode).toBe('LH-101');
    });

    it('enforces IDOR: returns 404 when Tenant B requests Tenant A JSON archive', async () => {
      const res = await request(app)
        .get(`/api/exports/json?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminB}`])
        .expect(404);

      expect(res.body.status).toBe(404);
    });
  });

  describe('Unauthenticated Access Control', () => {
    it('returns 401 when requesting exports without session token', async () => {
      await request(app)
        .get(`/api/exports/pdf/wall-charts?timetableId=${timetableA._id}`)
        .expect(401);

      await request(app)
        .get(`/api/exports/csv/master?timetableId=${timetableA._id}`)
        .expect(401);

      await request(app)
        .get(`/api/exports/excel/master?timetableId=${timetableA._id}`)
        .expect(401);

      await request(app)
        .get(`/api/exports/json?timetableId=${timetableA._id}`)
        .expect(401);
    });
  });

  describe('Excel (.xlsx) Exports & CSV Formula Injection Neutralization', () => {
    it('generates and streams valid .xlsx master spreadsheet with headers and formatting', async () => {
      const res = await request(app)
        .get(`/api/v1/exports/excel/master?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .buffer(true)
        .parse((response, callback) => {
          const chunks: Buffer[] = [];
          response.on('data', (c) => chunks.push(Buffer.from(c)));
          response.on('end', () => callback(null, Buffer.concat(chunks)));
        })
        .expect(200);

      expect(res.headers['content-type']).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(res.headers['content-disposition']).toContain('.xlsx');
      expect(Buffer.isBuffer(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(1000);
      // Verify ZIP/OOXML magic bytes for .xlsx (PK\x03\x04)
      expect(res.body[0]).toBe(0x50);
      expect(res.body[1]).toBe(0x4b);
      expect(res.body[2]).toBe(0x03);
      expect(res.body[3]).toBe(0x04);
    });

    it('generates and streams valid .xlsx single-cohort spreadsheet', async () => {
      const res = await request(app)
        .get(`/api/v1/exports/excel/cohort/${cohortA1._id}?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .buffer(true)
        .parse((response, callback) => {
          const chunks: Buffer[] = [];
          response.on('data', (c) => chunks.push(Buffer.from(c)));
          response.on('end', () => callback(null, Buffer.concat(chunks)));
        })
        .expect(200);

      expect(res.headers['content-type']).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(res.headers['content-disposition']).toContain(`${cohortA1.code}_2026-2027.xlsx`);
      expect(Buffer.isBuffer(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThan(1000);
    });

    it('neutralizes CSV formula injection characters (=, +, -, @) in cell values', async () => {
      // Create a course with formula injection characters in name
      const dangerousCourse = await Course.create({
        institutionId: institutionA._id,
        departmentId: cohortA1.departmentId,
        code: 'CS999',
        name: '=cmd|\' /C calc\'!A0',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: venueLH101.venueTypeId,
      });

      timetableA.sessions.push({
        courseId: dangerousCourse._id,
        educatorId: educatorRao._id,
        venueId: venueLH101._id,
        cohortId: cohortA1._id,
        day: 2,
        slot: 1,
        duration: 1,
      });
      await timetableA.save();

      const res = await request(app)
        .get(`/api/v1/exports/csv/master?timetableId=${timetableA._id}`)
        .set('Cookie', [`accessToken=${tokenAdminA}`])
        .expect(200);

      const csvContent = res.text;
      // Formula must be prepended with single-quote to prevent execution
      expect(csvContent).toContain("\"'=cmd|' /C calc'!A0\"");
    });
  });
});
