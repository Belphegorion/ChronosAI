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

describe('Atomic CSV Import Pipeline (/api/import/*)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5004,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_import',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-import-secret-at-least-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-import-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institution: any;
  let admin: any;
  let token: string;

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

    institution = await Institution.create({
      name: 'Imperial Institute of Technology',
      code: 'IIT',
      slug: 'iit',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
    });

    admin = await User.create({
      institutionId: institution._id,
      email: 'admin@iit.edu',
      passwordHash: 'dummy',
      name: 'Admin IIT',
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

  describe('GET /api/import/templates/:entityType', () => {
    it('streams CSV templates with valid headers for all supported types', async () => {
      const types = ['venues', 'educators', 'courses', 'offerings', 'cohorts'];
      for (const t of types) {
        const res = await request(app)
          .get(`/api/import/templates/${t}`)
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toContain('text/csv');
        expect(res.headers['content-disposition']).toContain(`${t}-template.csv`);
        expect(res.text.length).toBeGreaterThan(10);
      }
    });

    it('returns 404 for unknown template type', async () => {
      const res = await request(app)
        .get('/api/import/templates/unknown_entities')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(404);
    });
  });

  describe('Atomicity & Rollback Guard: POST /api/import/csv/:entityType', () => {
    beforeEach(async () => {
      // Seed pre-requisite VenueTypes
      await VenueType.create({
        institutionId: institution._id,
        code: 'LECTURE_HALL',
        name: 'Lecture Hall',
        isSpecialized: false,
      });
      await VenueType.create({
        institutionId: institution._id,
        code: 'COMPUTER_LAB',
        name: 'Computing Lab',
        isSpecialized: true,
      });
    });

    it('rejects batch and writes ZERO records if any row is invalid', async () => {
      const badCsv = `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags
LH-101,Alan Turing Auditorium,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR
LH-102,Ada Lovelace Hall,Aryabhata Block,1,-10,LECTURE_HALL,PROJECTOR
LH-103,Charles Babbage Room,Aryabhata Block,1,60,NON_EXISTENT_TYPE,PROJECTOR`;

      const res = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(badCsv), 'venues.csv');

      expect(res.status).toBe(400);
      expect(res.body.insertedRows).toBe(0);
      expect(res.body.errors.length).toBeGreaterThanOrEqual(2);

      // Verify row 3 (line 3) capacity error and row 4 (line 4) VenueType error
      const capacityErr = res.body.errors.find((e: any) => e.field === 'capacity');
      expect(capacityErr).toBeDefined();
      expect(capacityErr.row).toBe(3);

      const typeErr = res.body.errors.find((e: any) => e.field === 'venueType');
      expect(typeErr).toBeDefined();
      expect(typeErr.row).toBe(4);

      // Invariant: zero records in database
      const count = await Venue.countDocuments({ institutionId: institution._id }).setOptions({ skipTenantScoping: true });
      expect(count).toBe(0);
    });

    it('validates dry-run mode without writing to database', async () => {
      const validCsv = `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags
LH-101,Alan Turing Auditorium,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR;SMART_BOARD
LH-102,Ada Lovelace Hall,Aryabhata Block,1,75,LECTURE_HALL,PROJECTOR
LAB-AI,AI Lab,Ramanujan Block,2,40,COMPUTER_LAB,GPU_CLUSTER`;

      const res = await request(app)
        .post('/api/import/csv/venues?dryRun=true')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(validCsv), 'venues.csv');

      expect(res.status).toBe(200);
      expect(res.body.totalRows).toBe(3);
      expect(res.body.validRows).toBe(3);
      expect(res.body.insertedRows).toBe(0);
      expect(res.body.errors).toHaveLength(0);

      // Database remains untouched
      const count = await Venue.countDocuments({ institutionId: institution._id }).setOptions({ skipTenantScoping: true });
      expect(count).toBe(0);
    });

    it('successfully imports valid CSV when dryRun=false', async () => {
      const validCsv = `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags
LH-101,Alan Turing Auditorium,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR;SMART_BOARD
LH-102,Ada Lovelace Hall,Aryabhata Block,1,75,LECTURE_HALL,PROJECTOR
LAB-AI,AI Lab,Ramanujan Block,2,40,COMPUTER_LAB,GPU_CLUSTER`;

      const res = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(validCsv), 'venues.csv');

      expect(res.status).toBe(200);
      expect(res.body.totalRows).toBe(3);
      expect(res.body.validRows).toBe(3);
      expect(res.body.insertedRows).toBe(3);

      const count = await Venue.countDocuments({ institutionId: institution._id }).setOptions({ skipTenantScoping: true });
      expect(count).toBe(3);

      const inserted = await Venue.findOne({ code: 'LAB-AI' }).setOptions({ skipTenantScoping: true });
      expect(inserted).toBeDefined();
      expect(inserted?.capacity).toBe(40);
      expect(inserted?.equipmentTags).toContain('GPU_CLUSTER');
    });

    it('rejects intra-batch duplicate codes with exact row reporting', async () => {
      const dupCsv = `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags
LH-101,Alan Turing Auditorium,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR
LH-101,Duplicate Auditorium,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR`;

      const res = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(dupCsv), 'venues.csv');

      expect(res.status).toBe(400);
      expect(res.body.insertedRows).toBe(0);
      const dupErr = res.body.errors.find((e: any) => e.field === 'code');
      expect(dupErr).toBeDefined();
      expect(dupErr.row).toBe(3);
      expect(dupErr.reason).toContain('Duplicate venue code within uploaded batch');
    });

    it('imports optional IsSpare column and rejects invalid IsSpare values', async () => {
      const spareCsv = `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags,IsSpare
LH-105,Regular Hall,Main,1,70,LECTURE_HALL,PROJECTOR,false
LH-SPARE,Backup Hall,Annex,1,75,LECTURE_HALL,PROJECTOR,true`;

      const okRes = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(spareCsv), 'venues-spare.csv');

      expect(okRes.status).toBe(200);
      expect(okRes.body.insertedRows).toBe(2);

      const regular = await Venue.findOne({ code: 'LH-105' }).setOptions({ skipTenantScoping: true });
      const spare = await Venue.findOne({ code: 'LH-SPARE' }).setOptions({ skipTenantScoping: true });
      expect(regular?.isSpare).toBe(false);
      expect(spare?.isSpare).toBe(true);

      const badSpareCsv = `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags,IsSpare
LH-BAD,Invalid Flag Hall,Main,1,60,LECTURE_HALL,PROJECTOR,MAYBE`;

      const badRes = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(badSpareCsv), 'venues-bad-spare.csv');

      expect(badRes.status).toBe(400);
      expect(badRes.body.insertedRows).toBe(0);
      const spareErr = badRes.body.errors.find((e: any) => e.field === 'isSpare');
      expect(spareErr).toBeDefined();
      expect(spareErr.row).toBe(2);
    });
  });

  describe('Full Relational CSV Import Pipeline (Educators, Courses, Cohorts, Offerings)', () => {
    it('executes end-to-end relational ingestion resolving foreign keys by natural codes', async () => {
      // 1. Setup Department & Program
      const dept = await Department.create({
        institutionId: institution._id,
        name: 'Computer Science & Engineering',
        code: 'CSE',
      });

      await Program.create({
        institutionId: institution._id,
        departmentId: dept._id,
        name: 'Bachelor of Technology in CS',
        code: 'B.TECH-CSE',
        durationYears: 4,
      });

      const vtHall = await VenueType.create({
        institutionId: institution._id,
        code: 'LECTURE_HALL',
        name: 'Lecture Hall',
        isSpecialized: false,
      });

      await VenueType.create({
        institutionId: institution._id,
        code: 'COMPUTER_LAB',
        name: 'Computing Lab',
        isSpecialized: true,
      });

      await Venue.create({
        institutionId: institution._id,
        code: 'LH-101',
        name: 'Lecture Hall 101',
        building: 'Block A',
        floor: 1,
        capacity: 80,
        venueTypeId: vtHall._id,
      });

      // 2. Ingest Courses
      const coursesCsv = `Code,Name,DepartmentCode,Type,LectureHours,TutorialHours,PracticalHours,RequiredVenueTypeCode
CS301,Algorithms,CSE,THEORY,3,1,0,LECTURE_HALL
CS391,Algorithms Lab,CSE,LAB,0,0,2,COMPUTER_LAB`;

      const coursesRes = await request(app)
        .post('/api/import/csv/courses')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(coursesCsv), 'courses.csv');
      expect(coursesRes.status).toBe(200);
      expect(coursesRes.body.insertedRows).toBe(2);

      // 3. Ingest Educators (referencing QualifiedCourses CS301;CS391)
      const educatorsCsv = `EmployeeCode,Name,Email,DepartmentCode,MaxHoursPerDay,MaxHoursPerWeek,QualifiedCourses
EMP-101,Prof. A. Rao,a.rao@iit.edu,CSE,4,16,CS301;CS391
EMP-102,Dr. Meenakshi,m.sundaram@iit.edu,CSE,4,18,CS301`;

      const educatorsRes = await request(app)
        .post('/api/import/csv/educators')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(educatorsCsv), 'educators.csv');
      expect(educatorsRes.status).toBe(200);
      expect(educatorsRes.body.insertedRows).toBe(2);

      // 4. Ingest Cohorts
      const cohortsCsv = `DepartmentCode,ProgramCode,Year,Semester,Section,Headcount,BaseVenueCode
CSE,B.TECH-CSE,3,5,A,64,LH-101`;

      const cohortsRes = await request(app)
        .post('/api/import/csv/cohorts')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(cohortsCsv), 'cohorts.csv');
      expect(cohortsRes.status).toBe(200);
      expect(cohortsRes.body.insertedRows).toBe(1);

      // 5. Ingest Offerings (connecting Course CS301 x Cohort CSE-3A x Educator EMP-101)
      const offeringsCsv = `CourseCode,CohortCode,EducatorCode,SessionsPerWeek,DurationSlots,RequiredVenueType,PinnedVenueCode
CS301,CSE-3A,EMP-101,4,1,LECTURE_HALL,LH-101
CS391,CSE-3A,EMP-101,1,2,COMPUTER_LAB,`;

      const offeringsRes = await request(app)
        .post('/api/import/csv/offerings')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(offeringsCsv), 'offerings.csv');
      expect(offeringsRes.status).toBe(200);
      expect(offeringsRes.body.insertedRows).toBe(2);

      const insertedOfferings = await CourseOffering.find({}).setOptions({ skipTenantScoping: true });
      expect(insertedOfferings).toHaveLength(2);
      expect(insertedOfferings[0].sessionsPerWeek).toBe(4);
      expect(insertedOfferings[1].sessionDurationSlots).toBe(2);
    });

    it('rejects empty CSV and invalid entity types with 400 Bad Request', async () => {
      // Empty CSV
      const emptyRes = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(''), 'empty.csv');
      expect(emptyRes.status).toBe(400);

      // Unsupported entity type
      const badTypeRes = await request(app)
        .post('/api/import/csv/unsupported_entity')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from('Col1,Col2\nVal1,Val2'), 'test.csv');
      expect(badTypeRes.status).toBe(400);
      expect(badTypeRes.body.detail).toContain('Unsupported entity type');
    });

    it('rejects educator import when maxHoursPerDay exceeds maxHoursPerWeek', async () => {
      await Department.create({
        institutionId: institution._id,
        name: 'CS Dept',
        code: 'CS',
      });

      const badEducatorCsv = `EmployeeCode,Name,Email,DepartmentCode,MaxHoursPerDay,MaxHoursPerWeek
EMP-999,Prof Invalid,invalid@iit.edu,CS,8,6`;

      const res = await request(app)
        .post('/api/import/csv/educators')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(badEducatorCsv), 'educators.csv');

      expect(res.status).toBe(400);
      expect(res.body.insertedRows).toBe(0);
      const err = res.body.errors.find((e: any) => e.field === 'maxHoursPerDay');
      expect(err).toBeDefined();
      expect(err.reason).toContain('maxHoursPerDay cannot be greater than maxHoursPerWeek');
    });

    it('handles UTF-8 BOM in uploaded CSV files seamlessly without corrupting headers', async () => {
      await VenueType.create({
        institutionId: institution._id,
        code: 'LECTURE_HALL',
        name: 'Lecture Hall',
        isSpecialized: false,
      });

      const bomCsv = '\uFEFFCode,Name,Building,Floor,Capacity,VenueType,EquipmentTags\nLH-BOM,BOM Hall,Main,1,50,LECTURE_HALL,';
      const res = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(bomCsv, 'utf8'), 'venues_bom.csv');

      expect(res.status).toBe(200);
      expect(res.body.insertedRows).toBe(1);
      const inserted = await Venue.findOne({ code: 'LH-BOM' }).setOptions({ skipTenantScoping: true });
      expect(inserted).toBeDefined();
      expect(inserted?.name).toBe('BOM Hall');
    });

    it('rejects batch when course offerings contains duplicate course+cohort within same batch', async () => {
      const dept = await Department.create({ institutionId: institution._id, name: 'CS', code: 'CS_DUP' });
      const prog = await Program.create({ institutionId: institution._id, departmentId: dept._id, name: 'CS', code: 'CS_P' });
      await Cohort.create({ institutionId: institution._id, departmentId: dept._id, programId: prog._id, code: 'C_DUP', name: 'Cohort Dup', academicYear: 1, semester: 1, section: 'A', headcount: 50 });
      await Course.create({ institutionId: institution._id, departmentId: dept._id, code: 'CRS_DUP', name: 'Course Dup', type: 'THEORY', lectureHours: 3 });
      await Educator.create({ institutionId: institution._id, departmentId: dept._id, employeeCode: 'EMP_DUP', name: 'Prof Dup', email: 'dup@iit.edu', maxHoursPerDay: 4, maxHoursPerWeek: 16 });

      const dupOfferingsCsv = `CourseCode,CohortCode,EducatorCode,SessionsPerWeek,DurationSlots,RequiredVenueType,PinnedVenueCode
CRS_DUP,C_DUP,EMP_DUP,3,1,,
CRS_DUP,C_DUP,EMP_DUP,2,1,,`;

      const res = await request(app)
        .post('/api/import/csv/offerings')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(dupOfferingsCsv), 'offerings_dup.csv');

      expect(res.status).toBe(400);
      expect(res.body.insertedRows).toBe(0);
      const err = res.body.errors.find((e: any) => e.field === 'courseCode');
      expect(err).toBeDefined();
      expect(err.reason).toContain('Duplicate course offering');
    });

    it('rejects cohort import when program belongs to a different department', async () => {
      const deptCS = await Department.create({ institutionId: institution._id, name: 'CS', code: 'CS_MIS' });
      const _deptEE = await Department.create({ institutionId: institution._id, name: 'EE', code: 'EE_MIS' });
      await Program.create({ institutionId: institution._id, departmentId: deptCS._id, name: 'CS Prog', code: 'PROG_CS' });

      // CSV specifies DepartmentCode EE_MIS but ProgramCode PROG_CS (which belongs to CS_MIS)
      const misCohortCsv = `DepartmentCode,ProgramCode,Code,Name,Year,Semester,Section,Headcount,BaseVenueCode
EE_MIS,PROG_CS,EE-MIS-1A,EE Mismatched Sec A,1,1,A,50,`;

      const res = await request(app)
        .post('/api/import/csv/cohorts')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', Buffer.from(misCohortCsv), 'cohorts_mis.csv');

      expect(res.status).toBe(400);
      expect(res.body.insertedRows).toBe(0);
      const err = res.body.errors.find((e: any) => e.field === 'programCode');
      expect(err).toBeDefined();
      expect(err.reason).toContain('does not belong to Department');
    });
  });
});

