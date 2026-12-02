import fs from 'node:fs';
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { cloneDefaultTimeConfig, type EnvConfig } from '@chronosai/shared-types';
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
  SolverJob,
  AIConstraintAudit,
  AuditLog,
  AcademicYear,
  Term,
  CalendarEvent,
  CalendarDayException,
  ExamTimetable,
  ImportSession,
  ImportIssue,
  syncTimetableSlots,
} from '../models/index.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  signAccessToken,
  setAuthCookies,
  clearAuthCookies,
} from '../utils/crypto.js';
import { TenantContext } from '../tenancy/tenantContext.js';

export async function purgeDemoTenant(institutionId: Types.ObjectId | string): Promise<void> {
  const instId = typeof institutionId === 'string' ? new Types.ObjectId(institutionId) : institutionId;

  const demoImportSessions = await ImportSession.find({ institutionId: instId })
    .select('storagePath')
    .setOptions({ skipTenantScoping: true })
    .lean();
  for (const sess of demoImportSessions) {
    if (sess.storagePath && fs.existsSync(sess.storagePath)) {
      try {
        fs.unlinkSync(sess.storagePath);
      } catch {
        // Best-effort file cleanup
      }
    }
  }

  await Promise.all([
    Institution.deleteOne({ _id: instId }),
    User.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    RefreshToken.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Department.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Program.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Cohort.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    StudentGroup.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    VenueType.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Venue.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Educator.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Course.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    ElectiveBasket.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    CourseOffering.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    DynamicHODRule.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Timetable.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    TimetableSlot.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    GenerationRun.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    SolverJob.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    AIConstraintAudit.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    AuditLog.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    AcademicYear.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    Term.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    CalendarEvent.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    CalendarDayException.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    ExamTimetable.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    ImportSession.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    ImportIssue.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
  ]);
}

export async function purgeExpiredDemoTenants(): Promise<number> {
  // 1. Purge all expired demo institutions still recorded in MongoDB
  const expiredDemos = await Institution.find({
    isDemo: true,
    expiresAt: { $lte: new Date() },
  });

  let count = 0;
  for (const demo of expiredDemos) {
    await purgeDemoTenant(demo._id as Types.ObjectId);
    count++;
  }

  // 2. Cascade purge orphaned demo tenants whose Institution was already purged by MongoDB TTL
  const demoUsers = await User.find({ email: /^demo-admin-[a-z0-9]+@chronosai\.org$/ }).setOptions({
    skipTenantScoping: true,
  });
  for (const demoUser of demoUsers) {
    if (demoUser.institutionId) {
      const instExists = await Institution.exists({ _id: demoUser.institutionId });
      if (!instExists) {
        await purgeDemoTenant(demoUser.institutionId as Types.ObjectId);
        count++;
      }
    }
  }

  return count;
}

export function createDemoController(config: EnvConfig) {
  const isProduction = config.NODE_ENV === 'production';

  return {
    /**
     * POST /api/demo/seed
     * Seeds an ephemeral demo campus tenant with 4 cohorts, 7 educators, 6 venues,
     * and a pre-seeded PUBLISHED timetable with all 37 conflict-free sessions.
     */
    seed: async (_req: Request, res: Response) => {
      // Opportunistic cleanup of expired demo tenants
      try {
        await purgeExpiredDemoTenants();
      } catch {
        // Non-blocking cleanup
      }

      const demoSuffix = generateSecureToken(2).toUpperCase();
      const code = `DEMO-AIT-${demoSuffix}`;
      const slug = `demo-ait-${demoSuffix.toLowerCase()}`;
      const institutionName = 'Apex Institute of Technology (Demo Campus)';
      const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2 hours TTL

      // 1. Create Isolated Demo Institution
      const institution = new Institution({
        name: institutionName,
        code,
        slug,
        isDemo: true,
        expiresAt,
        timezone: 'Asia/Kolkata',
        academicYear: '2026-2027',
        term: 'ODD',
        timeConfig: cloneDefaultTimeConfig(),
        terminology: {
          educator: 'Faculty',
          cohort: 'Section',
          venue: 'Classroom',
        },
        onboarding: {
          status: 'complete',
          completedAt: new Date(),
          draftData: {},
        },
      });
      await institution.save();
      const institutionId = institution._id as Types.ObjectId;

      // 2. Create Root Admin User
      const adminEmail = `demo-admin-${demoSuffix.toLowerCase()}@chronosai.org`;
      const passwordHash = await hashPassword('DemoAdmin123!');
      const user = new User({
        institutionId,
        email: adminEmail,
        passwordHash,
        name: 'Demo Administrator',
        role: 'ADMIN',
        emailVerified: true,
      });
      await user.save();

      // 3. Departments
      const deptCSE = await Department.create({
        institutionId,
        name: 'Computer Science & Engineering',
        code: 'CSE',
        hodName: 'Dr. Meenakshi Sundaram',
      });
      const deptECE = await Department.create({
        institutionId,
        name: 'Electronics & Communication',
        code: 'ECE',
        hodName: 'Prof. Priyanka Sen',
      });

      // 4. Programs
      const progCSE = await Program.create({
        institutionId,
        departmentId: deptCSE._id,
        name: 'B.Tech Computer Science & Engineering',
        code: 'BT-CSE',
        durationYears: 4,
      });
      const progECE = await Program.create({
        institutionId,
        departmentId: deptECE._id,
        name: 'B.Tech Electronics & Communication',
        code: 'BT-ECE',
        durationYears: 4,
      });

      // 5. Venue Types
      const vtLecture = await VenueType.create({
        institutionId,
        name: 'Lecture Hall',
        code: 'LECTURE_HALL',
        isSpecialized: false,
      });
      const vtLab = await VenueType.create({
        institutionId,
        name: 'Computer Laboratory',
        code: 'COMPUTER_LAB',
        isSpecialized: true,
      });

      // 6. 6 Venues
      const vLH101 = await Venue.create({
        institutionId,
        code: 'LH-101',
        name: 'Turing Hall (LH-101)',
        building: 'Aryabhata Block',
        floor: 1,
        capacity: 80,
        venueTypeId: vtLecture._id,
      });
      const vLH102 = await Venue.create({
        institutionId,
        code: 'LH-102',
        name: 'Von Neumann Hall (LH-102)',
        building: 'Aryabhata Block',
        floor: 1,
        capacity: 75,
        venueTypeId: vtLecture._id,
      });
      const vLH201 = await Venue.create({
        institutionId,
        code: 'LH-201',
        name: 'Shannon Seminar Hall (LH-201)',
        building: 'Ramanujan Block',
        floor: 2,
        capacity: 70,
        venueTypeId: vtLecture._id,
      });
      const vLabAI = await Venue.create({
        institutionId,
        code: 'LAB-AI',
        name: 'AI GPU Facility (LAB-AI)',
        building: 'Technology Block',
        floor: 2,
        capacity: 40,
        venueTypeId: vtLab._id,
      });
      const vLabSft = await Venue.create({
        institutionId,
        code: 'LAB-SFT',
        name: 'Software Engineering Lab (LAB-SFT)',
        building: 'Technology Block',
        floor: 1,
        capacity: 35,
        venueTypeId: vtLab._id,
      });
      const vLabSys = await Venue.create({
        institutionId,
        code: 'LAB-SYS',
        name: 'Systems & Kernels Lab (LAB-SYS)',
        building: 'Technology Block',
        floor: 1,
        capacity: 35,
        venueTypeId: vtLab._id,
      });

      // 7. 4 Cohorts
      const cCSE3A = await Cohort.create({
        institutionId,
        departmentId: deptCSE._id,
        programId: progCSE._id,
        code: 'CSE-3A',
        name: 'B.Tech Computer Science & Engineering (Year 3 - Sec A)',
        academicYear: 3,
        semester: 5,
        section: 'A',
        headcount: 64,
        baseVenueId: vLH101._id,
        advisorName: 'Dr. Meenakshi Sundaram',
      });
      const cCSE3B = await Cohort.create({
        institutionId,
        departmentId: deptCSE._id,
        programId: progCSE._id,
        code: 'CSE-3B',
        name: 'B.Tech Computer Science & Engineering (Year 3 - Sec B)',
        academicYear: 3,
        semester: 5,
        section: 'B',
        headcount: 62,
        baseVenueId: vLH102._id,
        advisorName: 'Prof. Neha Sharma',
      });
      const cECE2A = await Cohort.create({
        institutionId,
        departmentId: deptECE._id,
        programId: progECE._id,
        code: 'ECE-2A',
        name: 'B.Tech Electronics & Communication Engineering (Year 2 - Sec A)',
        academicYear: 2,
        semester: 3,
        section: 'A',
        headcount: 58,
        baseVenueId: vLH201._id,
        advisorName: 'Prof. Priyanka Sen',
      });
      const cAIML3A = await Cohort.create({
        institutionId,
        departmentId: deptCSE._id,
        programId: progCSE._id,
        code: 'AIML-3A',
        name: 'B.Tech AI & Machine Learning (Year 3 - Sec A)',
        academicYear: 3,
        semester: 5,
        section: 'A',
        headcount: 60,
        baseVenueId: vLH201._id,
        advisorName: 'Dr. Vikram Kapoor',
      });

      // 8. Student Groups (split into lab-sized batches <= 35 seats)
      const [sgCSE3A_1, sgCSE3A_2, sgCSE3B_1, sgCSE3B_2, sgAIML3A_1] = await StudentGroup.create([
        {
          institutionId,
          cohortId: cCSE3A._id,
          code: 'CSE-3A-G1',
          name: 'CSE-3A Group 1',
          headcount: 32,
        },
        {
          institutionId,
          cohortId: cCSE3A._id,
          code: 'CSE-3A-G2',
          name: 'CSE-3A Group 2',
          headcount: 32,
        },
        {
          institutionId,
          cohortId: cCSE3B._id,
          code: 'CSE-3B-G1',
          name: 'CSE-3B Group 1',
          headcount: 31,
        },
        {
          institutionId,
          cohortId: cCSE3B._id,
          code: 'CSE-3B-G2',
          name: 'CSE-3B Group 2',
          headcount: 31,
        },
        {
          institutionId,
          cohortId: cAIML3A._id,
          code: 'AIML-3A-G1',
          name: 'AIML-3A Group 1',
          headcount: 30,
        },
        {
          institutionId,
          cohortId: cAIML3A._id,
          code: 'AIML-3A-G2',
          name: 'AIML-3A Group 2',
          headcount: 30,
        },
      ]);

      // 9. 11 Courses
      const crsCS301 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS301',
        name: 'Design & Analysis of Algorithms',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 1,
        practicalHours: 0,
        requiredVenueTypeId: vtLecture._id,
      });
      const crsCS302 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS302',
        name: 'Database Management Systems',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: vtLecture._id,
      });
      const crsCS303 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS303',
        name: 'Operating Systems & Kernels',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: vtLecture._id,
      });
      const crsCS304 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS304',
        name: 'Artificial Intelligence & Neural Nets',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: vtLecture._id,
      });
      const crsCS305 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS305',
        name: 'Computer Networks & Security',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: vtLecture._id,
      });
      const crsCS391 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS391',
        name: 'AI & Data Engineering Studio',
        type: 'LAB',
        lectureHours: 0,
        tutorialHours: 0,
        practicalHours: 2,
        requiredVenueTypeId: vtLab._id,
      });
      const crsCS392 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS392',
        name: 'DBMS Enterprise Lab',
        type: 'LAB',
        lectureHours: 0,
        tutorialHours: 0,
        practicalHours: 2,
        requiredVenueTypeId: vtLab._id,
      });
      const crsCS393 = await Course.create({
        institutionId,
        departmentId: deptCSE._id,
        code: 'CS393',
        name: 'OS & Systems Programming Lab',
        type: 'LAB',
        lectureHours: 0,
        tutorialHours: 0,
        practicalHours: 2,
        requiredVenueTypeId: vtLab._id,
      });
      const crsEC201 = await Course.create({
        institutionId,
        departmentId: deptECE._id,
        code: 'EC201',
        name: 'Signals & Systems',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: vtLecture._id,
      });
      const crsEC202 = await Course.create({
        institutionId,
        departmentId: deptECE._id,
        code: 'EC202',
        name: 'Analog Electronic Circuits',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: vtLecture._id,
      });
      const crsEC291 = await Course.create({
        institutionId,
        departmentId: deptECE._id,
        code: 'EC291',
        name: 'Analog Hardware Studio',
        type: 'LAB',
        lectureHours: 0,
        tutorialHours: 0,
        practicalHours: 2,
        requiredVenueTypeId: vtLecture._id,
      });

      // 10. 7 Educators
      const emp101 = await Educator.create({
        institutionId,
        employeeCode: 'EMP-101',
        name: 'Prof. A. Rao',
        email: `prof.rao.${demoSuffix.toLowerCase()}@chronosai.org`,
        departmentId: deptCSE._id,
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        qualifiedCourseIds: [crsCS301._id, crsCS304._id],
      });
      const emp102 = await Educator.create({
        institutionId,
        employeeCode: 'EMP-102',
        name: 'Dr. M. Sundaram',
        email: `dr.sundaram.${demoSuffix.toLowerCase()}@chronosai.org`,
        departmentId: deptCSE._id,
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        qualifiedCourseIds: [crsCS302._id, crsCS392._id],
      });
      const emp103 = await Educator.create({
        institutionId,
        employeeCode: 'EMP-103',
        name: 'Prof. Neha Sharma',
        email: `prof.sharma.${demoSuffix.toLowerCase()}@chronosai.org`,
        departmentId: deptCSE._id,
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        qualifiedCourseIds: [crsCS303._id, crsCS393._id, crsCS304._id],
      });
      const emp104 = await Educator.create({
        institutionId,
        employeeCode: 'EMP-104',
        name: 'Dr. Vikram Kapoor',
        email: `dr.kapoor.${demoSuffix.toLowerCase()}@chronosai.org`,
        departmentId: deptCSE._id,
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        qualifiedCourseIds: [crsCS304._id, crsCS391._id],
      });
      const emp105 = await Educator.create({
        institutionId,
        employeeCode: 'EMP-105',
        name: 'Dr. Rajesh Verma',
        email: `dr.verma.${demoSuffix.toLowerCase()}@chronosai.org`,
        departmentId: deptCSE._id,
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        qualifiedCourseIds: [crsCS305._id, crsEC201._id, crsEC202._id],
      });
      const emp106 = await Educator.create({
        institutionId,
        employeeCode: 'EMP-106',
        name: 'Prof. Priyanka Sen',
        email: `prof.sen.${demoSuffix.toLowerCase()}@chronosai.org`,
        departmentId: deptECE._id,
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        qualifiedCourseIds: [crsEC201._id, crsEC202._id],
      });
      const emp107 = await Educator.create({
        institutionId,
        employeeCode: 'EMP-107',
        name: 'Dr. Arvind Gupta',
        email: `dr.gupta.${demoSuffix.toLowerCase()}@chronosai.org`,
        departmentId: deptECE._id,
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        qualifiedCourseIds: [crsEC202._id, crsEC291._id],
      });

      // 11. Course Offerings across all 4 cohorts (Total 21 offerings)
      // CSE-3A Offerings (8)
      const offCS301_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS301._id,
        cohortId: cCSE3A._id,
        educatorId: emp101._id,
        sessionsPerWeek: 4,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH101._id,
      });
      const offCS302_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS302._id,
        cohortId: cCSE3A._id,
        educatorId: emp102._id,
        sessionsPerWeek: 4,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH101._id,
      });
      const offCS303_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS303._id,
        cohortId: cCSE3A._id,
        educatorId: emp103._id,
        sessionsPerWeek: 3,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH101._id,
      });
      const offCS304_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS304._id,
        cohortId: cCSE3A._id,
        educatorId: emp104._id,
        sessionsPerWeek: 2,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH101._id,
      });
      const offCS305_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS305._id,
        cohortId: cCSE3A._id,
        educatorId: emp105._id,
        sessionsPerWeek: 3,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH101._id,
      });
      const offCS391_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS391._id,
        cohortId: cCSE3A._id,
        studentGroupId: sgCSE3A_1._id,
        educatorId: emp104._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 2,
        requiredVenueTypeId: vtLab._id,
        pinnedVenueId: vLabAI._id,
      });
      const offCS392_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS392._id,
        cohortId: cCSE3A._id,
        studentGroupId: sgCSE3A_2._id,
        educatorId: emp102._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 2,
        requiredVenueTypeId: vtLab._id,
        pinnedVenueId: vLabSft._id,
      });
      const offCS393_3A = await CourseOffering.create({
        institutionId,
        courseId: crsCS393._id,
        cohortId: cCSE3A._id,
        studentGroupId: sgCSE3A_1._id,
        educatorId: emp103._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 2,
        requiredVenueTypeId: vtLab._id,
        pinnedVenueId: vLabSys._id,
      });

      // CSE-3B Offerings (7)
      const offCS301_3B = await CourseOffering.create({
        institutionId,
        courseId: crsCS301._id,
        cohortId: cCSE3B._id,
        educatorId: emp101._id,
        sessionsPerWeek: 2,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH102._id,
      });
      const offCS302_3B = await CourseOffering.create({
        institutionId,
        courseId: crsCS302._id,
        cohortId: cCSE3B._id,
        educatorId: emp102._id,
        sessionsPerWeek: 3,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH102._id,
      });
      const offCS303_3B = await CourseOffering.create({
        institutionId,
        courseId: crsCS303._id,
        cohortId: cCSE3B._id,
        educatorId: emp103._id,
        sessionsPerWeek: 3,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH102._id,
      });
      const offCS304_3B = await CourseOffering.create({
        institutionId,
        courseId: crsCS304._id,
        cohortId: cCSE3B._id,
        educatorId: emp104._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH102._id,
      });
      const offCS305_3B = await CourseOffering.create({
        institutionId,
        courseId: crsCS305._id,
        cohortId: cCSE3B._id,
        educatorId: emp105._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH102._id,
      });
      const offCS392_3B = await CourseOffering.create({
        institutionId,
        courseId: crsCS392._id,
        cohortId: cCSE3B._id,
        studentGroupId: sgCSE3B_1._id,
        educatorId: emp102._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 2,
        requiredVenueTypeId: vtLab._id,
        pinnedVenueId: vLabSft._id,
      });
      const offCS393_3B = await CourseOffering.create({
        institutionId,
        courseId: crsCS393._id,
        cohortId: cCSE3B._id,
        studentGroupId: sgCSE3B_2._id,
        educatorId: emp103._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 2,
        requiredVenueTypeId: vtLab._id,
        pinnedVenueId: vLabSys._id,
      });

      // ECE-2A Offerings (3)
      const offEC201_2A = await CourseOffering.create({
        institutionId,
        courseId: crsEC201._id,
        cohortId: cECE2A._id,
        educatorId: emp106._id,
        sessionsPerWeek: 2,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH201._id,
      });
      const offEC202_2A = await CourseOffering.create({
        institutionId,
        courseId: crsEC202._id,
        cohortId: cECE2A._id,
        educatorId: emp107._id,
        sessionsPerWeek: 2,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH201._id,
      });
      const offEC291_2A = await CourseOffering.create({
        institutionId,
        courseId: crsEC291._id,
        cohortId: cECE2A._id,
        educatorId: emp107._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 2,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH201._id,
      });

      // AIML-3A Offerings (3)
      const offCS301_AI = await CourseOffering.create({
        institutionId,
        courseId: crsCS301._id,
        cohortId: cAIML3A._id,
        educatorId: emp101._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH201._id,
      });
      const offCS304_AI = await CourseOffering.create({
        institutionId,
        courseId: crsCS304._id,
        cohortId: cAIML3A._id,
        educatorId: emp104._id,
        sessionsPerWeek: 2,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vtLecture._id,
        pinnedVenueId: vLH201._id,
      });
      const offCS391_AI = await CourseOffering.create({
        institutionId,
        courseId: crsCS391._id,
        cohortId: cAIML3A._id,
        studentGroupId: sgAIML3A_1._id,
        educatorId: emp104._id,
        sessionsPerWeek: 1,
        sessionDurationSlots: 2,
        requiredVenueTypeId: vtLab._id,
        pinnedVenueId: vLabAI._id,
      });

      // 12. Dynamic HOD Rules
      await DynamicHODRule.create([
        {
          institutionId,
          departmentId: deptCSE._id,
          name: 'Contiguous 2-Hour Practical Lab',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: offCS391_3A._id,
          targetDay: 1,
          targetDuration: 2,
          isHard: true,
          active: true,
        },
        {
          institutionId,
          departmentId: deptCSE._id,
          name: 'Mid-Week Algorithms Blackout',
          ruleType: 'TEMPORAL_BLACKOUT',
          courseOfferingId: offCS301_3A._id,
          targetDay: 3,
          targetSlot: 4,
          isHard: true,
          active: true,
        },
        {
          institutionId,
          departmentId: deptCSE._id,
          name: 'Weekly Mathematics & DBMS Quota',
          ruleType: 'WEEKLY_QUOTA',
          courseOfferingId: offCS302_3A._id,
          quotaCount: 4,
          isHard: true,
          active: true,
        },
        {
          institutionId,
          departmentId: deptCSE._id,
          name: 'Daily Systems Dispersion Cap',
          ruleType: 'DAILY_DISPERSION',
          courseOfferingId: offCS393_3A._id,
          targetDuration: 2,
          isHard: false,
          active: true,
        },
      ]);

      // 13. Pre-seeded PUBLISHED Timetable with all 37 verified sessions
      const sessions = [
        // CSE-3A (18 sessions)
        { courseOfferingId: offCS301_3A._id, courseId: crsCS301._id, cohortId: cCSE3A._id, educatorId: emp101._id, venueId: vLH101._id, day: 1, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS302_3A._id, courseId: crsCS302._id, cohortId: cCSE3A._id, educatorId: emp102._id, venueId: vLH101._id, day: 1, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS303_3A._id, courseId: crsCS303._id, cohortId: cCSE3A._id, educatorId: emp103._id, venueId: vLH101._id, day: 1, slot: 2, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS391_3A._id, courseId: crsCS391._id, cohortId: cCSE3A._id, studentGroupId: sgCSE3A_1._id, educatorId: emp104._id, venueId: vLabAI._id, day: 1, slot: 4, duration: 2, sessionType: 'PRACTICAL' },
        { courseOfferingId: offCS304_3A._id, courseId: crsCS304._id, cohortId: cCSE3A._id, educatorId: emp104._id, venueId: vLH101._id, day: 2, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS301_3A._id, courseId: crsCS301._id, cohortId: cCSE3A._id, educatorId: emp101._id, venueId: vLH101._id, day: 2, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS392_3A._id, courseId: crsCS392._id, cohortId: cCSE3A._id, studentGroupId: sgCSE3A_2._id, educatorId: emp102._id, venueId: vLabSft._id, day: 2, slot: 2, duration: 2, sessionType: 'PRACTICAL' },
        { courseOfferingId: offCS305_3A._id, courseId: crsCS305._id, cohortId: cCSE3A._id, educatorId: emp105._id, venueId: vLH101._id, day: 2, slot: 5, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS303_3A._id, courseId: crsCS303._id, cohortId: cCSE3A._id, educatorId: emp103._id, venueId: vLH101._id, day: 3, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS302_3A._id, courseId: crsCS302._id, cohortId: cCSE3A._id, educatorId: emp102._id, venueId: vLH101._id, day: 3, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS301_3A._id, courseId: crsCS301._id, cohortId: cCSE3A._id, educatorId: emp101._id, venueId: vLH101._id, day: 3, slot: 2, duration: 1, sessionType: 'TUTORIAL' },
        { courseOfferingId: offCS305_3A._id, courseId: crsCS305._id, cohortId: cCSE3A._id, educatorId: emp105._id, venueId: vLH101._id, day: 3, slot: 4, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS304_3A._id, courseId: crsCS304._id, cohortId: cCSE3A._id, educatorId: emp104._id, venueId: vLH101._id, day: 4, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS305_3A._id, courseId: crsCS305._id, cohortId: cCSE3A._id, educatorId: emp105._id, venueId: vLH101._id, day: 4, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS393_3A._id, courseId: crsCS393._id, cohortId: cCSE3A._id, studentGroupId: sgCSE3A_1._id, educatorId: emp103._id, venueId: vLabSys._id, day: 4, slot: 4, duration: 2, sessionType: 'PRACTICAL' },
        { courseOfferingId: offCS301_3A._id, courseId: crsCS301._id, cohortId: cCSE3A._id, educatorId: emp101._id, venueId: vLH101._id, day: 5, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS302_3A._id, courseId: crsCS302._id, cohortId: cCSE3A._id, educatorId: emp102._id, venueId: vLH101._id, day: 5, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS303_3A._id, courseId: crsCS303._id, cohortId: cCSE3A._id, educatorId: emp103._id, venueId: vLH101._id, day: 5, slot: 2, duration: 1, sessionType: 'LECTURE' },

        // CSE-3B (10 sessions)
        { courseOfferingId: offCS302_3B._id, courseId: crsCS302._id, cohortId: cCSE3B._id, educatorId: emp102._id, venueId: vLH102._id, day: 1, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS301_3B._id, courseId: crsCS301._id, cohortId: cCSE3B._id, educatorId: emp101._id, venueId: vLH102._id, day: 1, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS392_3B._id, courseId: crsCS392._id, cohortId: cCSE3B._id, studentGroupId: sgCSE3B_1._id, educatorId: emp102._id, venueId: vLabSft._id, day: 1, slot: 4, duration: 2, sessionType: 'PRACTICAL' },
        { courseOfferingId: offCS303_3B._id, courseId: crsCS303._id, cohortId: cCSE3B._id, educatorId: emp103._id, venueId: vLH102._id, day: 2, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS304_3B._id, courseId: crsCS304._id, cohortId: cCSE3B._id, educatorId: emp104._id, venueId: vLH102._id, day: 2, slot: 2, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS393_3B._id, courseId: crsCS393._id, cohortId: cCSE3B._id, studentGroupId: sgCSE3B_2._id, educatorId: emp103._id, venueId: vLabSys._id, day: 2, slot: 4, duration: 2, sessionType: 'PRACTICAL' },
        { courseOfferingId: offCS301_3B._id, courseId: crsCS301._id, cohortId: cCSE3B._id, educatorId: emp101._id, venueId: vLH102._id, day: 3, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS305_3B._id, courseId: crsCS305._id, cohortId: cCSE3B._id, educatorId: emp105._id, venueId: vLH102._id, day: 3, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS302_3B._id, courseId: crsCS302._id, cohortId: cCSE3B._id, educatorId: emp102._id, venueId: vLH102._id, day: 4, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS303_3B._id, courseId: crsCS303._id, cohortId: cCSE3B._id, educatorId: emp103._id, venueId: vLH102._id, day: 4, slot: 1, duration: 1, sessionType: 'LECTURE' },

        // ECE-2A (5 sessions)
        { courseOfferingId: offEC201_2A._id, courseId: crsEC201._id, cohortId: cECE2A._id, educatorId: emp106._id, venueId: vLH201._id, day: 1, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offEC202_2A._id, courseId: crsEC202._id, cohortId: cECE2A._id, educatorId: emp107._id, venueId: vLH201._id, day: 1, slot: 1, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offEC291_2A._id, courseId: crsEC291._id, cohortId: cECE2A._id, educatorId: emp107._id, venueId: vLH201._id, day: 1, slot: 4, duration: 2, sessionType: 'PRACTICAL' },
        { courseOfferingId: offEC201_2A._id, courseId: crsEC201._id, cohortId: cECE2A._id, educatorId: emp106._id, venueId: vLH201._id, day: 2, slot: 0, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offEC202_2A._id, courseId: crsEC202._id, cohortId: cECE2A._id, educatorId: emp105._id, venueId: vLH201._id, day: 2, slot: 1, duration: 1, sessionType: 'LECTURE' },

        // AIML-3A (4 sessions)
        { courseOfferingId: offCS304_AI._id, courseId: crsCS304._id, cohortId: cAIML3A._id, educatorId: emp104._id, venueId: vLH201._id, day: 1, slot: 3, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS301_AI._id, courseId: crsCS301._id, cohortId: cAIML3A._id, educatorId: emp101._id, venueId: vLH201._id, day: 1, slot: 2, duration: 1, sessionType: 'LECTURE' },
        { courseOfferingId: offCS391_AI._id, courseId: crsCS391._id, cohortId: cAIML3A._id, studentGroupId: sgAIML3A_1._id, educatorId: emp104._id, venueId: vLabAI._id, day: 3, slot: 4, duration: 2, sessionType: 'PRACTICAL' },
        { courseOfferingId: offCS304_AI._id, courseId: crsCS304._id, cohortId: cAIML3A._id, educatorId: emp104._id, venueId: vLH201._id, day: 4, slot: 2, duration: 1, sessionType: 'LECTURE' },
      ].map((s) => ({
        ...s,
        dayOfWeek: s.day,
        startSlotIndex: s.slot,
        durationSlots: s.duration,
      }));

      const timetable = new Timetable({
        institutionId,
        academicYear: '2026-2027',
        term: 'ODD',
        status: 'PUBLISHED',
        version: 1,
        publishedAt: new Date(),
        publishedBy: user._id,
        sessions,
        metrics: {
          solverStatus: 'OPTIMAL',
          solveTimeMs: 820,
          objectiveValue: 142.5,
          gapPercent: 0,
        },
      });
      await timetable.save();
      await syncTimetableSlots(timetable);

      // 14. Sign in session & issue auth cookies
      const accessToken = signAccessToken(
        {
          userId: user._id.toString(),
          institutionId: institutionId.toString(),
          role: 'ADMIN',
          emailVerified: true,
        },
        config.JWT_ACCESS_SECRET
      );

      const rawRefreshToken = generateSecureToken(32);
      const tokenHash = hashToken(rawRefreshToken);
      const refreshExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const refreshTokenDoc = new RefreshToken({
        userId: user._id,
        institutionId,
        tokenHash,
        expiresAt: refreshExpiresAt,
      });
      await refreshTokenDoc.save();

      setAuthCookies(res, accessToken, rawRefreshToken, isProduction);

      return res.status(201).json({
        success: true,
        redirectUrl: '/app',
        institution: {
          id: institutionId.toString(),
          name: institution.name,
          code: institution.code,
          slug: institution.slug,
          isDemo: true,
          expiresAt: institution.expiresAt,
          onboarding: institution.onboarding,
          timeConfig: institution.timeConfig,
        },
        user: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
          emailVerified: user.emailVerified,
          institutionId: institutionId.toString(),
        },
      });
    },

    /**
     * DELETE /api/demo/purge
     * Atomically drops the current demo tenant and purges auth cookies.
     */
    purge: async (req: Request, res: Response) => {
      const institutionId = req.user?.institutionId || TenantContext.getTenantId();
      if (!institutionId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Missing Institution Context',
          status: 400,
          detail: 'No active institution context found in request.',
          instance: req.originalUrl,
        });
      }

      const instDoc = await Institution.findById(institutionId);
      if (!instDoc) {
        clearAuthCookies(res, isProduction);
        return res.status(200).json({
          success: true,
          message: 'Institution does not exist; session cookies purged.',
        });
      }

      // Safety: only drop demo tenants via this endpoint
      if (!instDoc.isDemo && !instDoc.code.startsWith('DEMO-')) {
        return res.status(403).json({
          type: 'https://chronosai.internal/errors/forbidden',
          title: 'Purge Not Permitted',
          status: 403,
          detail: 'Only ephemeral demo institutions can be purged via /api/demo/purge.',
          instance: req.originalUrl,
        });
      }

      await purgeDemoTenant(institutionId);
      clearAuthCookies(res, isProduction);

      return res.status(200).json({
        success: true,
        message: 'Demo sandbox purged successfully',
      });
    },

    /**
     * POST /api/demo/cleanup
     * Background trigger to purge all expired demo institutions.
     */
    cleanup: async (_req: Request, res: Response) => {
      const purgedCount = await purgeExpiredDemoTenants();
      return res.status(200).json({
        success: true,
        purgedCount,
      });
    },
  };
}
