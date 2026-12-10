import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import mongoose, { Types } from 'mongoose';
import {
  cloneDefaultInstitutionLeaveSettings,
  cloneDefaultWorkingWeekConfig,
} from '@chronosai/shared-types';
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
  DevicePushToken,
  LeavePolicyConfig,
  LeaveBalance,
  LeaveLedgerEntry,
  LeaveDayOccupancy,
  LeaveRequest,
  LeaveAttachment,
  SubstitutionAssignment,
  Notification,
  syncTimetableSlots,
} from '../models/index.js';
import { hashPassword } from '../utils/crypto.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { ensureDefaultLeavePolicies } from '../services/leavePolicyService.js';
import { parseDateKeyToUtcDate } from '../utils/dateKeys.js';

export const SISTEC_CREDENTIALS = {
  email: 'admin@sistec.ac.in',
  password: 'Sistec@2026!',
  institutionName: 'Sagar Institute of Science, Technology and Research (SISTec-R)',
  institutionCode: 'SISTEC-R',
  institutionSlug: 'sistec-r',
} as const;

export interface SistecSeedResult {
  institutionId: string;
  institutionName: string;
  institutionCode: string;
  adminUserId: string;
  email: string;
  password: string;
  timetableId: string;
  academicYearId: string;
  termId: string;
  syncedSlotsCount: number;
  calendarEventsCount: number;
  leavePoliciesCount: number;
  counts: {
    departments: number;
    programs: number;
    cohorts: number;
    studentGroups: number;
    venueTypes: number;
    venues: number;
    educators: number;
    courses: number;
    electiveBaskets: number;
    offerings: number;
    rules: number;
    sessions: number;
  };
}

async function purgeExistingSistecTenant(): Promise<void> {
  const existingUsers = await User.find({
    $or: [
      { email: SISTEC_CREDENTIALS.email },
      { email: /@sistec\.ac\.in$/i },
    ],
  }).setOptions({ skipTenantScoping: true });
  const existingInsts = await Institution.find({
    $or: [
      { code: SISTEC_CREDENTIALS.institutionCode },
      { slug: SISTEC_CREDENTIALS.institutionSlug },
    ],
  });

  const instIds = new Set<string>();
  for (const u of existingUsers) {
    if (u.institutionId) instIds.add(u.institutionId.toString());
  }
  for (const inst of existingInsts) {
    instIds.add(inst._id.toString());
  }

  for (const idStr of instIds) {
    const instId = new Types.ObjectId(idStr);

    const importSessions = await ImportSession.find({ institutionId: instId })
      .select('storagePath')
      .setOptions({ skipTenantScoping: true })
      .lean();
    for (const sess of importSessions) {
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
      DevicePushToken.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      LeavePolicyConfig.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      LeaveBalance.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      LeaveLedgerEntry.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      LeaveDayOccupancy.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      LeaveRequest.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      LeaveAttachment.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      SubstitutionAssignment.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
      Notification.deleteMany({ institutionId: instId }).setOptions({ skipTenantScoping: true }),
    ]);
  }
}

/**
 * Seeds the complete Sagar Institute of Science, Technology and Research (SISTec-R)
 * JUL-DEC-2026 (W.E.F 07/09/26) V-SEM CSE-1 & CSE-2 showcase dataset idempotently.
 */
export async function seedSistecShowcase(options?: {
  logger?: (msg: string) => void;
}): Promise<SistecSeedResult> {
  const log = options?.logger ?? (() => {});

  // 1. Cleanly remove any previous SISTec-R tenant (isolated from other tenants)
  await purgeExistingSistecTenant();

  // 2. Create Institution with exact SISTec-R 6-day Mon-Sat, 09:35 start, 6x60m periods, 35m lunch after P4
  const institution = await Institution.create({
    name: SISTEC_CREDENTIALS.institutionName,
    code: SISTEC_CREDENTIALS.institutionCode,
    slug: SISTEC_CREDENTIALS.institutionSlug,
    isDemo: false,
    address: 'Sikandrabad, Near Ratibad, Bhadbhada Road, Bhopal, Madhya Pradesh',
    timezone: 'Asia/Kolkata',
    academicYear: 'JUL-DEC-2026',
    term: 'ODD',
    timeConfig: {
      days: [1, 2, 3, 4, 5, 6],
      dayStart: '09:35',
      slotMinutes: 60,
      slotsPerDay: 6,
      breaks: [{ afterSlot: 4, minutes: 35, label: 'Lunch Break' }],
    },
    workingWeekConfig: cloneDefaultWorkingWeekConfig([1, 2, 3, 4, 5, 6]),
    leaveSettings: cloneDefaultInstitutionLeaveSettings(),
    terminology: {
      educator: 'Faculty',
      cohort: 'Section',
      venue: 'Room / Lab',
    },
    signatories: [
      {
        role: 'Time Table In-Charge',
        name: 'Dr. Anuj Kumar Pal',
        title: 'Time Table In-Charge, Dept. of CSE',
      },
      {
        role: 'HOD',
        name: 'Dr. Nikhlesh Pathik',
        title: 'Head of Department, Dept. of CSE',
      },
      {
        role: 'Principal',
        name: 'Principal, SISTec-R',
        title: 'Principal',
      },
    ],
    onboarding: {
      status: 'complete',
      completedAt: new Date(),
      draftData: {
        session: 'JUL-DEC-2026',
        wef: '07/09/26',
      },
    },
  });

  const institutionId = institution._id as Types.ObjectId;
  log(`Created institution: ${institution.name} (${institutionId})`);

  return TenantContext.run(institutionId.toString(), async () => {
    // 3. Deterministic Verified Admin Account
    const passwordHash = await hashPassword(SISTEC_CREDENTIALS.password);
    const adminUser = await User.create({
      institutionId,
      email: SISTEC_CREDENTIALS.email,
      passwordHash,
      name: 'Dr. Anuj Kumar Pal',
      role: 'ADMIN',
      emailVerified: true,
    });

    // 4. Department & Program
    const deptCSE = await Department.create({
      institutionId,
      name: 'Department of Computer Science and Engineering',
      code: 'CSE',
      hodName: 'Dr. Nikhlesh Pathik',
    });

    const progBTCSE = await Program.create({
      institutionId,
      departmentId: deptCSE._id,
      name: 'B.Tech Computer Science and Engineering',
      code: 'BT-CSE',
      durationYears: 4,
    });

    // 5. Venue Types
    const vtLecture = await VenueType.create({
      institutionId,
      code: 'LECTURE_HALL',
      name: 'Lecture Classroom',
      isSpecialized: false,
    });

    const vtLab = await VenueType.create({
      institutionId,
      code: 'COMPUTER_LAB',
      name: 'Computer Laboratory',
      isSpecialized: true,
    });

    // 6. Venues (LAB-8, Room No-212, Lab-7/Lab-6 Cluster + individual Lab-7, Lab-6, backup classroom)
    const vLab8 = await Venue.create({
      institutionId,
      code: 'LAB-8',
      name: 'Lab-8 (Super-50 Computing Lab)',
      building: 'CSE Academic Block',
      floor: 2,
      capacity: 60,
      venueTypeId: vtLab._id,
      equipmentTags: ['Linux', 'Python', 'DBMS', 'Projector'],
    });

    const vRoom212 = await Venue.create({
      institutionId,
      code: 'ROOM-212',
      name: 'Room No-212',
      building: 'Main Academic Block',
      floor: 2,
      capacity: 70,
      venueTypeId: vtLecture._id,
      equipmentTags: ['Projector', 'Smart Board'],
    });

    const vLab76 = await Venue.create({
      institutionId,
      code: 'LAB-7-6',
      name: 'Lab-7, Lab-6 (CSE Computing Cluster)',
      building: 'CSE Academic Block',
      floor: 2,
      capacity: 60,
      venueTypeId: vtLab._id,
      equipmentTags: ['Linux', 'Python', 'DBMS', 'TOC'],
    });

    await Venue.create({
      institutionId,
      code: 'LAB-7',
      name: 'Lab-7 (Computing Lab)',
      building: 'CSE Academic Block',
      floor: 2,
      capacity: 60,
      venueTypeId: vtLab._id,
      equipmentTags: ['Linux', 'Python', 'DBMS'],
    });

    await Venue.create({
      institutionId,
      code: 'LAB-6',
      name: 'Lab-6 (Computing Lab)',
      building: 'CSE Academic Block',
      floor: 2,
      capacity: 60,
      venueTypeId: vtLab._id,
      equipmentTags: ['Linux', 'Python', 'TOC'],
    });

    await Venue.create({
      institutionId,
      code: 'ROOM-213',
      name: 'Room No-213 (Backup Lecture Classroom)',
      building: 'Main Academic Block',
      floor: 2,
      capacity: 70,
      venueTypeId: vtLecture._id,
      equipmentTags: ['Projector'],
      isSpare: true,
    });

    // 7. Cohorts (Sections)
    const cohortCSE1 = await Cohort.create({
      institutionId,
      departmentId: deptCSE._id,
      programId: progBTCSE._id,
      code: 'V-SEM-CSE-1',
      name: 'V-SEM-CSE-1 (Super-50)',
      academicYear: 3,
      semester: 5,
      section: '1',
      headcount: 50,
      baseVenueId: vLab8._id,
      advisorName: 'Dr. Anuj Kumar Pal',
    });

    const cohortCSE2 = await Cohort.create({
      institutionId,
      departmentId: deptCSE._id,
      programId: progBTCSE._id,
      code: 'V-SEM-CSE-2',
      name: 'V-SEM-CSE-2',
      academicYear: 3,
      semester: 5,
      section: '2',
      headcount: 60,
      baseVenueId: vRoom212._id,
      advisorName: 'Dr. Nikhlesh Pathik',
    });

    // 8. Student Groups (Sub-batches for lab clustering)
    const studentGroups = await StudentGroup.create([
      {
        institutionId,
        cohortId: cohortCSE1._id,
        code: 'CSE-1-G1',
        name: 'V-SEM-CSE-1 Batch A',
        headcount: 25,
      },
      {
        institutionId,
        cohortId: cohortCSE1._id,
        code: 'CSE-1-G2',
        name: 'V-SEM-CSE-1 Batch B',
        headcount: 25,
      },
      {
        institutionId,
        cohortId: cohortCSE2._id,
        code: 'CSE-2-G1',
        name: 'V-SEM-CSE-2 Batch A (Lab-7)',
        headcount: 30,
      },
      {
        institutionId,
        cohortId: cohortCSE2._id,
        code: 'CSE-2-G2',
        name: 'V-SEM-CSE-2 Batch B (Lab-6)',
        headcount: 30,
      },
    ]);

    // 9. Courses (17 distinct curriculum units from grid)
    const crsCRTV = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'CRT-V',
      name: 'CRT-V (Campus Recruitment Training)',
      type: 'THEORY',
      lectureHours: 2,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsComm = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'COMM-SKILL',
      name: 'Comm. Skill (Communication Skills)',
      type: 'THEORY',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsDBMS = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'DBMS',
      name: 'Database Management Systems',
      type: 'THEORY',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsAmcatCOA = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'AMCAT-COA',
      name: 'AMCAT-V-(COA)',
      type: 'THEORY',
      lectureHours: 1,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsTOC = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'TOC',
      name: 'Theory of Computation',
      type: 'THEORY',
      lectureHours: 4,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsDAElec = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'DA-CS-ELEC',
      name: 'Data Analytics OR Cyber Security',
      type: 'ELECTIVE',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsCSElec = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'CS-DA-ELEC',
      name: 'Data Analytics OR Cyber Security',
      type: 'ELECTIVE',
      lectureHours: 3,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsIWT = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'IWT',
      name: 'Internet and Web Technology',
      type: 'THEORY',
      lectureHours: 4,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsMinorP1 = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'MINOR-P1',
      name: 'Minor Project-I',
      type: 'TUTORIAL',
      lectureHours: 0,
      tutorialHours: 1,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsLib = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'LIB',
      name: 'LIB (Library)',
      type: 'TUTORIAL',
      lectureHours: 0,
      tutorialHours: 1,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsAmcatOS = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'AMCAT-OS',
      name: 'AMCAT-V-(OS)',
      type: 'THEORY',
      lectureHours: 1,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsAmcatADA = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'AMCAT-ADA',
      name: 'AMCAT-V-(ADA)',
      type: 'THEORY',
      lectureHours: 1,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vtLecture._id,
    });

    const crsLinuxLab = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'LINUX',
      name: 'LINUX Lab',
      type: 'LAB',
      lectureHours: 0,
      tutorialHours: 0,
      practicalHours: 2,
      requiredVenueTypeId: vtLab._id,
    });

    const crsPythonLab = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'PYTHON',
      name: 'PYTHON Lab',
      type: 'LAB',
      lectureHours: 0,
      tutorialHours: 0,
      practicalHours: 4,
      requiredVenueTypeId: vtLab._id,
    });

    const crsDbmsLab = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'DBMS-LAB',
      name: 'DBMS LAB',
      type: 'LAB',
      lectureHours: 0,
      tutorialHours: 0,
      practicalHours: 2,
      requiredVenueTypeId: vtLab._id,
    });

    const crsTocLab = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'TOC-LAB',
      name: 'TOC LAB',
      type: 'LAB',
      lectureHours: 0,
      tutorialHours: 0,
      practicalHours: 2,
      requiredVenueTypeId: vtLab._id,
    });

    const crsMinorProj = await Course.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'MINOR-PROJ',
      name: 'MINOR PROJ (Practical)',
      type: 'LAB',
      lectureHours: 0,
      tutorialHours: 0,
      practicalHours: 2,
      requiredVenueTypeId: vtLab._id,
    });

    // 10. 11 Educators (with qualified courses supporting autonomous disruption substitution)
    const eduAnkit = await Educator.create({
      institutionId,
      employeeCode: 'FAC-AS',
      name: 'Ankit Singh',
      email: 'ankit.singh@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [crsCRTV._id],
    });

    const eduBadal = await Educator.create({
      institutionId,
      employeeCode: 'FAC-BB',
      name: 'Badal Boss',
      email: 'badal.boss@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [crsComm._id, crsCRTV._id],
    });

    const eduNeeta = await Educator.create({
      institutionId,
      employeeCode: 'FAC-NA',
      name: 'Neeta Atrey',
      email: 'neeta.atrey@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [crsComm._id, crsCRTV._id],
    });

    const eduHimanshu = await Educator.create({
      institutionId,
      employeeCode: 'FAC-HY',
      name: 'Himanshu Yadav',
      email: 'himanshu.yadav@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [
        crsDBMS._id,
        crsDbmsLab._id,
        crsMinorP1._id,
        crsMinorProj._id,
        crsLib._id,
        crsAmcatOS._id,
        crsAmcatCOA._id,
        crsDAElec._id,
        crsCSElec._id,
      ],
    });

    const eduAnuradha = await Educator.create({
      institutionId,
      employeeCode: 'FAC-AM',
      name: 'Anuradha Mangal',
      email: 'anuradha.mangal@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [
        crsDBMS._id,
        crsDbmsLab._id,
        crsDAElec._id,
        crsCSElec._id,
        crsLib._id,
      ],
    });

    const eduAnita = await Educator.create({
      institutionId,
      employeeCode: 'FAC-AT',
      name: 'Anita Tandan',
      email: 'anita.tandan@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [
        crsTOC._id,
        crsTocLab._id,
        crsLib._id,
        crsAmcatADA._id,
        crsMinorP1._id,
        crsMinorProj._id,
      ],
    });

    const eduVasudha = await Educator.create({
      institutionId,
      employeeCode: 'FAC-VS',
      name: 'Vasudha Sharma',
      email: 'vasudha.sharma@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [crsIWT._id, crsPythonLab._id, crsLinuxLab._id],
    });

    const eduBV = await Educator.create({
      institutionId,
      employeeCode: 'FAC-BV',
      name: 'Faculty BV',
      email: 'faculty.bv@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [crsLinuxLab._id, crsPythonLab._id, crsIWT._id],
    });

    const eduNF2 = await Educator.create({
      institutionId,
      employeeCode: 'FAC-NF2',
      name: 'Faculty NF2',
      email: 'faculty.nf2@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [
        crsAmcatCOA._id,
        crsMinorP1._id,
        crsMinorProj._id,
        crsTocLab._id,
        crsTOC._id,
      ],
    });

    const eduNF = await Educator.create({
      institutionId,
      employeeCode: 'FAC-NF',
      name: 'Faculty NF',
      email: 'faculty.nf@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [crsCSElec._id, crsDAElec._id, crsAmcatOS._id],
    });

    const eduAnkur = await Educator.create({
      institutionId,
      employeeCode: 'FAC-AX',
      name: 'Ankur Saxena',
      email: 'ankur.saxena@sistec.ac.in',
      departmentId: deptCSE._id,
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
      qualifiedCourseIds: [
        crsAmcatADA._id,
        crsAmcatOS._id,
        crsDAElec._id,
        crsCSElec._id,
        crsMinorP1._id,
        crsMinorProj._id,
      ],
    });

    // 11. Elective Basket for parallel Data Analytics / Cyber Security (Mon P6, Tue P2, Wed P3)
    const electiveBasket = await ElectiveBasket.create({
      institutionId,
      departmentId: deptCSE._id,
      code: 'EL-V-SEM',
      name: 'V-Sem Elective (Data Analytics OR Cyber Security)',
      courseIds: [crsDAElec._id, crsCSElec._id],
      cohortIds: [cohortCSE1._id, cohortCSE2._id],
    });

    // 12. Course Offerings (34 offerings = 72 weekly period-hours across CSE-1 & CSE-2)
    // --- V-SEM-CSE-1 (Super-50) - 36 hrs/wk ---
    const off1_CRT = await CourseOffering.create({
      institutionId,
      courseId: crsCRTV._id,
      cohortId: cohortCSE1._id,
      educatorId: eduAnkit._id,
      sessionsPerWeek: 2,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_CommBB = await CourseOffering.create({
      institutionId,
      courseId: crsComm._id,
      cohortId: cohortCSE1._id,
      educatorId: eduBadal._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_CommNA = await CourseOffering.create({
      institutionId,
      courseId: crsComm._id,
      cohortId: cohortCSE1._id,
      educatorId: eduNeeta._id,
      sessionsPerWeek: 2,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_DBMS = await CourseOffering.create({
      institutionId,
      courseId: crsDBMS._id,
      cohortId: cohortCSE1._id,
      educatorId: eduHimanshu._id,
      sessionsPerWeek: 3,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_AmcatCOA = await CourseOffering.create({
      institutionId,
      courseId: crsAmcatCOA._id,
      cohortId: cohortCSE1._id,
      educatorId: eduNF2._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_TOC = await CourseOffering.create({
      institutionId,
      courseId: crsTOC._id,
      cohortId: cohortCSE1._id,
      educatorId: eduAnita._id,
      sessionsPerWeek: 4,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_Elec = await CourseOffering.create({
      institutionId,
      courseId: crsDAElec._id,
      cohortId: cohortCSE1._id,
      educatorId: eduAnuradha._id,
      electiveBasketId: electiveBasket._id,
      sessionsPerWeek: 3,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_IWT = await CourseOffering.create({
      institutionId,
      courseId: crsIWT._id,
      cohortId: cohortCSE1._id,
      educatorId: eduVasudha._id,
      sessionsPerWeek: 4,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_Linux = await CourseOffering.create({
      institutionId,
      courseId: crsLinuxLab._id,
      cohortId: cohortCSE1._id,
      educatorId: eduBV._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_Python = await CourseOffering.create({
      institutionId,
      courseId: crsPythonLab._id,
      cohortId: cohortCSE1._id,
      educatorId: eduVasudha._id,
      sessionsPerWeek: 2,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_MinorP1 = await CourseOffering.create({
      institutionId,
      courseId: crsMinorP1._id,
      cohortId: cohortCSE1._id,
      educatorId: eduHimanshu._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_DbmsLab = await CourseOffering.create({
      institutionId,
      courseId: crsDbmsLab._id,
      cohortId: cohortCSE1._id,
      educatorId: eduHimanshu._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_TocLab = await CourseOffering.create({
      institutionId,
      courseId: crsTocLab._id,
      cohortId: cohortCSE1._id,
      educatorId: eduAnita._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_Lib = await CourseOffering.create({
      institutionId,
      courseId: crsLib._id,
      cohortId: cohortCSE1._id,
      educatorId: eduHimanshu._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_AmcatOS = await CourseOffering.create({
      institutionId,
      courseId: crsAmcatOS._id,
      cohortId: cohortCSE1._id,
      educatorId: eduHimanshu._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_AmcatADA = await CourseOffering.create({
      institutionId,
      courseId: crsAmcatADA._id,
      cohortId: cohortCSE1._id,
      educatorId: eduAnkur._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vLab8._id,
    });
    const off1_MinorProj = await CourseOffering.create({
      institutionId,
      courseId: crsMinorProj._id,
      cohortId: cohortCSE1._id,
      educatorId: eduHimanshu._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab8._id,
    });

    // --- V-SEM-CSE-2 - 36 hrs/wk ---
    const off2_CommNA = await CourseOffering.create({
      institutionId,
      courseId: crsComm._id,
      cohortId: cohortCSE2._id,
      educatorId: eduNeeta._id,
      sessionsPerWeek: 2,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_CommBB = await CourseOffering.create({
      institutionId,
      courseId: crsComm._id,
      cohortId: cohortCSE2._id,
      educatorId: eduBadal._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_CRT = await CourseOffering.create({
      institutionId,
      courseId: crsCRTV._id,
      cohortId: cohortCSE2._id,
      educatorId: eduAnkit._id,
      sessionsPerWeek: 2,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_Python = await CourseOffering.create({
      institutionId,
      courseId: crsPythonLab._id,
      cohortId: cohortCSE2._id,
      educatorId: eduBV._id,
      sessionsPerWeek: 2,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab76._id,
    });
    const off2_DBMS = await CourseOffering.create({
      institutionId,
      courseId: crsDBMS._id,
      cohortId: cohortCSE2._id,
      educatorId: eduAnuradha._id,
      sessionsPerWeek: 3,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_Elec = await CourseOffering.create({
      institutionId,
      courseId: crsCSElec._id,
      cohortId: cohortCSE2._id,
      educatorId: eduNF._id,
      electiveBasketId: electiveBasket._id,
      sessionsPerWeek: 3,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_IWT = await CourseOffering.create({
      institutionId,
      courseId: crsIWT._id,
      cohortId: cohortCSE2._id,
      educatorId: eduVasudha._id,
      sessionsPerWeek: 4,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_MinorP1 = await CourseOffering.create({
      institutionId,
      courseId: crsMinorP1._id,
      cohortId: cohortCSE2._id,
      educatorId: eduNF2._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_DbmsLab = await CourseOffering.create({
      institutionId,
      courseId: crsDbmsLab._id,
      cohortId: cohortCSE2._id,
      educatorId: eduAnuradha._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab76._id,
    });
    const off2_TOC = await CourseOffering.create({
      institutionId,
      courseId: crsTOC._id,
      cohortId: cohortCSE2._id,
      educatorId: eduAnita._id,
      sessionsPerWeek: 4,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_MinorProj = await CourseOffering.create({
      institutionId,
      courseId: crsMinorProj._id,
      cohortId: cohortCSE2._id,
      educatorId: eduNF2._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab76._id,
    });
    const off2_Linux = await CourseOffering.create({
      institutionId,
      courseId: crsLinuxLab._id,
      cohortId: cohortCSE2._id,
      educatorId: eduBV._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab76._id,
    });
    const off2_TocLab = await CourseOffering.create({
      institutionId,
      courseId: crsTocLab._id,
      cohortId: cohortCSE2._id,
      educatorId: eduAnita._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 2,
      requiredVenueTypeId: vtLab._id,
      pinnedVenueId: vLab76._id,
    });
    const off2_AmcatCOA = await CourseOffering.create({
      institutionId,
      courseId: crsAmcatCOA._id,
      cohortId: cohortCSE2._id,
      educatorId: eduNF2._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_AmcatOS = await CourseOffering.create({
      institutionId,
      courseId: crsAmcatOS._id,
      cohortId: cohortCSE2._id,
      educatorId: eduHimanshu._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_Lib = await CourseOffering.create({
      institutionId,
      courseId: crsLib._id,
      cohortId: cohortCSE2._id,
      educatorId: eduAnita._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });
    const off2_AmcatADA = await CourseOffering.create({
      institutionId,
      courseId: crsAmcatADA._id,
      cohortId: cohortCSE2._id,
      educatorId: eduAnkur._id,
      sessionsPerWeek: 1,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vtLecture._id,
      pinnedVenueId: vRoom212._id,
    });

    // 13. Dynamic HOD Rules (All 4 satisfied by both seeded timetable and OR-Tools solver)
    const hodRules = await DynamicHODRule.create([
      {
        institutionId,
        departmentId: deptCSE._id,
        name: 'Weekly TOC Theory Quota (4 Lectures/Wk)',
        ruleType: 'WEEKLY_QUOTA',
        courseOfferingId: off1_TOC._id,
        quotaCount: 4,
        isHard: true,
        active: true,
      },
      {
        institutionId,
        departmentId: deptCSE._id,
        name: 'Weekly DBMS Theory Quota (3 Lectures/Wk)',
        ruleType: 'WEEKLY_QUOTA',
        courseOfferingId: off2_DBMS._id,
        quotaCount: 3,
        isHard: true,
        active: true,
      },
      {
        institutionId,
        departmentId: deptCSE._id,
        name: 'Daily Python Lab Dispersion Cap (CSE-1)',
        ruleType: 'DAILY_DISPERSION',
        courseOfferingId: off1_Python._id,
        targetDuration: 1,
        quotaCount: 1,
        isHard: true,
        active: true,
      },
      {
        institutionId,
        departmentId: deptCSE._id,
        name: 'AMCAT-ADA Monday Blackout (Ankur Saxena)',
        ruleType: 'TEMPORAL_BLACKOUT',
        educatorId: eduAnkur._id,
        targetDay: 1,
        isHard: true,
        active: true,
      },
    ]);

    // 13b. Academic Year, Term, Regional Calendar Events & Default Leave Policies
    const academicYear = await AcademicYear.create({
      institutionId,
      name: '2026-2027',
      startDate: parseDateKeyToUtcDate('2026-07-01'),
      endDate: parseDateKeyToUtcDate('2027-06-30'),
      startDateKey: '2026-07-01',
      endDateKey: '2027-06-30',
      status: 'ACTIVE',
      minTeachingDays: 180,
      regulatoryPreset: 'UGC_AICTE_INDIA',
    });

    const term = await Term.create({
      institutionId,
      academicYearId: academicYear._id,
      name: 'JUL-DEC-2026 (ODD Sem)',
      code: 'JUL-DEC-2026',
      type: 'ODD',
      startDate: parseDateKeyToUtcDate('2026-09-07'),
      endDate: parseDateKeyToUtcDate('2026-12-26'),
      startDateKey: '2026-09-07',
      endDateKey: '2026-12-26',
      status: 'ACTIVE',
      minTeachingDays: 90,
      minTeachingWeeks: 15,
      dayOrderStartIndex: 1,
    });

    const calendarEvents = await CalendarEvent.insertMany([
      {
        institutionId,
        academicYearId: academicYear._id,
        termId: term._id,
        title: 'Gandhi Jayanti',
        type: 'HOLIDAY',
        startDate: parseDateKeyToUtcDate('2026-10-02'),
        endDate: parseDateKeyToUtcDate('2026-10-02'),
        startDateKey: '2026-10-02',
        endDateKey: '2026-10-02',
        affectsTeaching: true,
        scope: 'INSTITUTE',
        source: 'MANUAL',
        confirmationStatus: 'CONFIRMED',
        createdBy: adminUser._id,
      },
      {
        institutionId,
        academicYearId: academicYear._id,
        termId: term._id,
        title: 'Dussehra (Vijaya Dashami)',
        type: 'HOLIDAY',
        startDate: parseDateKeyToUtcDate('2026-10-20'),
        endDate: parseDateKeyToUtcDate('2026-10-20'),
        startDateKey: '2026-10-20',
        endDateKey: '2026-10-20',
        affectsTeaching: true,
        scope: 'INSTITUTE',
        source: 'MANUAL',
        confirmationStatus: 'CONFIRMED',
        createdBy: adminUser._id,
      },
      {
        institutionId,
        academicYearId: academicYear._id,
        termId: term._id,
        title: 'Karwa Chauth (Restricted Holiday)',
        type: 'RESTRICTED_HOLIDAY',
        startDate: parseDateKeyToUtcDate('2026-10-29'),
        endDate: parseDateKeyToUtcDate('2026-10-29'),
        startDateKey: '2026-10-29',
        endDateKey: '2026-10-29',
        affectsTeaching: false,
        scope: 'INSTITUTE',
        source: 'MANUAL',
        confirmationStatus: 'CONFIRMED',
        createdBy: adminUser._id,
      },
      {
        institutionId,
        academicYearId: academicYear._id,
        termId: term._id,
        title: 'Diwali Mid-Term Vacation',
        type: 'VACATION',
        startDate: parseDateKeyToUtcDate('2026-11-09'),
        endDate: parseDateKeyToUtcDate('2026-11-11'),
        startDateKey: '2026-11-09',
        endDateKey: '2026-11-11',
        affectsTeaching: true,
        scope: 'INSTITUTE',
        source: 'MANUAL',
        confirmationStatus: 'CONFIRMED',
        createdBy: adminUser._id,
      },
    ]);

    const leavePolicies = await ensureDefaultLeavePolicies(institutionId.toString());

    // 14. Exact Published Timetable Sessions (60 sessions = 72 period-hours matching official SISTec-R chart)
    const rawSessions: Array<{
      courseOfferingId: Types.ObjectId;
      courseId: Types.ObjectId;
      cohortId: Types.ObjectId;
      educatorId: Types.ObjectId;
      venueId: Types.ObjectId;
      day: number;
      slot: number;
      duration: number;
      sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
    }> = [
      // =====================================================
      // V-SEM-CSE-1 (Super-50) - Base Venue: LAB-8 (30 sessions = 36 hrs)
      // =====================================================
      // Monday (day 1)
      { courseOfferingId: off1_CRT._id, courseId: crsCRTV._id, cohortId: cohortCSE1._id, educatorId: eduAnkit._id, venueId: vLab8._id, day: 1, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_CommBB._id, courseId: crsComm._id, cohortId: cohortCSE1._id, educatorId: eduBadal._id, venueId: vLab8._id, day: 1, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_DBMS._id, courseId: crsDBMS._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 1, slot: 2, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_AmcatCOA._id, courseId: crsAmcatCOA._id, cohortId: cohortCSE1._id, educatorId: eduNF2._id, venueId: vLab8._id, day: 1, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE1._id, educatorId: eduAnita._id, venueId: vLab8._id, day: 1, slot: 4, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_Elec._id, courseId: crsDAElec._id, cohortId: cohortCSE1._id, educatorId: eduAnuradha._id, venueId: vLab8._id, day: 1, slot: 5, duration: 1, sessionType: 'LECTURE' },

      // Tuesday (day 2)
      { courseOfferingId: off1_CommNA._id, courseId: crsComm._id, cohortId: cohortCSE1._id, educatorId: eduNeeta._id, venueId: vLab8._id, day: 2, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_Elec._id, courseId: crsDAElec._id, cohortId: cohortCSE1._id, educatorId: eduAnuradha._id, venueId: vLab8._id, day: 2, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_Linux._id, courseId: crsLinuxLab._id, cohortId: cohortCSE1._id, educatorId: eduBV._id, venueId: vLab8._id, day: 2, slot: 2, duration: 2, sessionType: 'PRACTICAL' },
      { courseOfferingId: off1_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE1._id, educatorId: eduAnita._id, venueId: vLab8._id, day: 2, slot: 4, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE1._id, educatorId: eduVasudha._id, venueId: vLab8._id, day: 2, slot: 5, duration: 1, sessionType: 'LECTURE' },

      // Wednesday (day 3)
      { courseOfferingId: off1_CommNA._id, courseId: crsComm._id, cohortId: cohortCSE1._id, educatorId: eduNeeta._id, venueId: vLab8._id, day: 3, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_CRT._id, courseId: crsCRTV._id, cohortId: cohortCSE1._id, educatorId: eduAnkit._id, venueId: vLab8._id, day: 3, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_Elec._id, courseId: crsDAElec._id, cohortId: cohortCSE1._id, educatorId: eduAnuradha._id, venueId: vLab8._id, day: 3, slot: 2, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE1._id, educatorId: eduVasudha._id, venueId: vLab8._id, day: 3, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE1._id, educatorId: eduVasudha._id, venueId: vLab8._id, day: 3, slot: 4, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE1._id, educatorId: eduAnita._id, venueId: vLab8._id, day: 3, slot: 5, duration: 1, sessionType: 'LECTURE' },

      // Thursday (day 4)
      { courseOfferingId: off1_Python._id, courseId: crsPythonLab._id, cohortId: cohortCSE1._id, educatorId: eduVasudha._id, venueId: vLab8._id, day: 4, slot: 0, duration: 2, sessionType: 'PRACTICAL' },
      { courseOfferingId: off1_MinorP1._id, courseId: crsMinorP1._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 4, slot: 2, duration: 1, sessionType: 'TUTORIAL' },
      { courseOfferingId: off1_DBMS._id, courseId: crsDBMS._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 4, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_DbmsLab._id, courseId: crsDbmsLab._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 4, slot: 4, duration: 2, sessionType: 'PRACTICAL' },

      // Friday (day 5)
      { courseOfferingId: off1_TocLab._id, courseId: crsTocLab._id, cohortId: cohortCSE1._id, educatorId: eduAnita._id, venueId: vLab8._id, day: 5, slot: 0, duration: 2, sessionType: 'PRACTICAL' },
      { courseOfferingId: off1_DBMS._id, courseId: crsDBMS._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 5, slot: 2, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_Lib._id, courseId: crsLib._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 5, slot: 3, duration: 1, sessionType: 'TUTORIAL' },
      { courseOfferingId: off1_Python._id, courseId: crsPythonLab._id, cohortId: cohortCSE1._id, educatorId: eduVasudha._id, venueId: vLab8._id, day: 5, slot: 4, duration: 2, sessionType: 'PRACTICAL' },

      // Saturday (day 6)
      { courseOfferingId: off1_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE1._id, educatorId: eduVasudha._id, venueId: vLab8._id, day: 6, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE1._id, educatorId: eduAnita._id, venueId: vLab8._id, day: 6, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_AmcatOS._id, courseId: crsAmcatOS._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 6, slot: 2, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_AmcatADA._id, courseId: crsAmcatADA._id, cohortId: cohortCSE1._id, educatorId: eduAnkur._id, venueId: vLab8._id, day: 6, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off1_MinorProj._id, courseId: crsMinorProj._id, cohortId: cohortCSE1._id, educatorId: eduHimanshu._id, venueId: vLab8._id, day: 6, slot: 4, duration: 2, sessionType: 'PRACTICAL' },

      // =====================================================
      // V-SEM-CSE-2 - Base Venue: Room No-212, Labs: Lab-7, Lab-6 (30 sessions = 36 hrs)
      // =====================================================
      // Monday (day 1)
      { courseOfferingId: off2_CommNA._id, courseId: crsComm._id, cohortId: cohortCSE2._id, educatorId: eduNeeta._id, venueId: vRoom212._id, day: 1, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_CRT._id, courseId: crsCRTV._id, cohortId: cohortCSE2._id, educatorId: eduAnkit._id, venueId: vRoom212._id, day: 1, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_Python._id, courseId: crsPythonLab._id, cohortId: cohortCSE2._id, educatorId: eduBV._id, venueId: vLab76._id, day: 1, slot: 2, duration: 2, sessionType: 'PRACTICAL' },
      { courseOfferingId: off2_DBMS._id, courseId: crsDBMS._id, cohortId: cohortCSE2._id, educatorId: eduAnuradha._id, venueId: vRoom212._id, day: 1, slot: 4, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_Elec._id, courseId: crsCSElec._id, cohortId: cohortCSE2._id, educatorId: eduNF._id, venueId: vRoom212._id, day: 1, slot: 5, duration: 1, sessionType: 'LECTURE' },

      // Tuesday (day 2)
      { courseOfferingId: off2_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE2._id, educatorId: eduVasudha._id, venueId: vRoom212._id, day: 2, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_Elec._id, courseId: crsCSElec._id, cohortId: cohortCSE2._id, educatorId: eduNF._id, venueId: vRoom212._id, day: 2, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_MinorP1._id, courseId: crsMinorP1._id, cohortId: cohortCSE2._id, educatorId: eduNF2._id, venueId: vRoom212._id, day: 2, slot: 2, duration: 1, sessionType: 'TUTORIAL' },
      { courseOfferingId: off2_DBMS._id, courseId: crsDBMS._id, cohortId: cohortCSE2._id, educatorId: eduAnuradha._id, venueId: vRoom212._id, day: 2, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_DbmsLab._id, courseId: crsDbmsLab._id, cohortId: cohortCSE2._id, educatorId: eduAnuradha._id, venueId: vLab76._id, day: 2, slot: 4, duration: 2, sessionType: 'PRACTICAL' },

      // Wednesday (day 3)
      { courseOfferingId: off2_CRT._id, courseId: crsCRTV._id, cohortId: cohortCSE2._id, educatorId: eduAnkit._id, venueId: vRoom212._id, day: 3, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_CommBB._id, courseId: crsComm._id, cohortId: cohortCSE2._id, educatorId: eduBadal._id, venueId: vRoom212._id, day: 3, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_Elec._id, courseId: crsCSElec._id, cohortId: cohortCSE2._id, educatorId: eduNF._id, venueId: vRoom212._id, day: 3, slot: 2, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_DBMS._id, courseId: crsDBMS._id, cohortId: cohortCSE2._id, educatorId: eduAnuradha._id, venueId: vRoom212._id, day: 3, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE2._id, educatorId: eduAnita._id, venueId: vRoom212._id, day: 3, slot: 4, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE2._id, educatorId: eduVasudha._id, venueId: vRoom212._id, day: 3, slot: 5, duration: 1, sessionType: 'LECTURE' },

      // Thursday (day 4)
      { courseOfferingId: off2_CommNA._id, courseId: crsComm._id, cohortId: cohortCSE2._id, educatorId: eduNeeta._id, venueId: vRoom212._id, day: 4, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE2._id, educatorId: eduAnita._id, venueId: vRoom212._id, day: 4, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_MinorProj._id, courseId: crsMinorProj._id, cohortId: cohortCSE2._id, educatorId: eduNF2._id, venueId: vLab76._id, day: 4, slot: 2, duration: 2, sessionType: 'PRACTICAL' },
      { courseOfferingId: off2_Linux._id, courseId: crsLinuxLab._id, cohortId: cohortCSE2._id, educatorId: eduBV._id, venueId: vLab76._id, day: 4, slot: 4, duration: 2, sessionType: 'PRACTICAL' },

      // Friday (day 5)
      { courseOfferingId: off2_Python._id, courseId: crsPythonLab._id, cohortId: cohortCSE2._id, educatorId: eduBV._id, venueId: vLab76._id, day: 5, slot: 0, duration: 2, sessionType: 'PRACTICAL' },
      { courseOfferingId: off2_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE2._id, educatorId: eduVasudha._id, venueId: vRoom212._id, day: 5, slot: 2, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE2._id, educatorId: eduAnita._id, venueId: vRoom212._id, day: 5, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_TocLab._id, courseId: crsTocLab._id, cohortId: cohortCSE2._id, educatorId: eduAnita._id, venueId: vLab76._id, day: 5, slot: 4, duration: 2, sessionType: 'PRACTICAL' },

      // Saturday (day 6)
      { courseOfferingId: off2_AmcatCOA._id, courseId: crsAmcatCOA._id, cohortId: cohortCSE2._id, educatorId: eduNF2._id, venueId: vRoom212._id, day: 6, slot: 0, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_AmcatOS._id, courseId: crsAmcatOS._id, cohortId: cohortCSE2._id, educatorId: eduHimanshu._id, venueId: vRoom212._id, day: 6, slot: 1, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_Lib._id, courseId: crsLib._id, cohortId: cohortCSE2._id, educatorId: eduAnita._id, venueId: vRoom212._id, day: 6, slot: 2, duration: 1, sessionType: 'TUTORIAL' },
      { courseOfferingId: off2_IWT._id, courseId: crsIWT._id, cohortId: cohortCSE2._id, educatorId: eduVasudha._id, venueId: vRoom212._id, day: 6, slot: 3, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_TOC._id, courseId: crsTOC._id, cohortId: cohortCSE2._id, educatorId: eduAnita._id, venueId: vRoom212._id, day: 6, slot: 4, duration: 1, sessionType: 'LECTURE' },
      { courseOfferingId: off2_AmcatADA._id, courseId: crsAmcatADA._id, cohortId: cohortCSE2._id, educatorId: eduAnkur._id, venueId: vRoom212._id, day: 6, slot: 5, duration: 1, sessionType: 'LECTURE' },
    ];

    const sessions = rawSessions.map((s) => ({
      ...s,
      dayOfWeek: s.day,
      startSlotIndex: s.slot,
      durationSlots: s.duration,
    }));

    const timetable = await Timetable.create({
      institutionId,
      academicYear: 'JUL-DEC-2026',
      term: 'ODD',
      academicYearId: academicYear._id,
      termId: term._id,
      status: 'PUBLISHED',
      version: 1,
      publishedAt: new Date(),
      publishedBy: adminUser._id,
      sessions,
      metrics: {
        solverStatus: 'OPTIMAL',
        solveTimeMs: 420,
        objectiveValue: 0,
        gapPercent: 0,
      },
    });

    await Term.updateOne(
      { _id: term._id },
      { $set: { activeTimetableId: timetable._id } }
    );

    const syncedSlotsCount = await syncTimetableSlots(
      timetable,
      new Set([off1_Elec._id.toString(), off2_Elec._id.toString()])
    );

    log(
      `Seeded PUBLISHED timetable ${timetable._id} with ${sessions.length} sessions (${syncedSlotsCount} TimetableSlot rows, 72 period-hours).`
    );

    return {
      institutionId: institutionId.toString(),
      institutionName: institution.name,
      institutionCode: institution.code,
      adminUserId: adminUser._id.toString(),
      email: SISTEC_CREDENTIALS.email,
      password: SISTEC_CREDENTIALS.password,
      timetableId: timetable._id.toString(),
      academicYearId: academicYear._id.toString(),
      termId: term._id.toString(),
      syncedSlotsCount,
      calendarEventsCount: calendarEvents.length,
      leavePoliciesCount: leavePolicies.length,
      counts: {
        departments: 1,
        programs: 1,
        cohorts: 2,
        studentGroups: studentGroups.length,
        venueTypes: 2,
        venues: 6,
        educators: 11,
        courses: 17,
        electiveBaskets: 1,
        offerings: 34,
        rules: hodRules.length,
        sessions: sessions.length,
      },
    };
  });
}

// Direct CLI execution support
const isMain =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  dotenv.config();
  const rootEnv = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../../.env'
  );
  dotenv.config({ path: rootEnv });

  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_dev';

  (async () => {
    try {
      await mongoose.connect(mongoUri);
      console.log(`[SISTec-R Seed] Connected to MongoDB: ${mongoUri.replace(/\/\/[^@]+@/, '//***@')}`);
      const result = await seedSistecShowcase({
        logger: (msg) => console.log(`[SISTec-R Seed] ${msg}`),
      });
      console.log('\n======================================================');
      console.log(' SISTec-R Showcase Seed Complete');
      console.log('======================================================');
      console.log(` Institution : ${result.institutionName}`);
      console.log(` Code        : ${result.institutionCode}`);
      console.log(` Login Email : ${result.email}`);
      console.log(` Password    : ${result.password}`);
      console.log(` Timetable   : ${result.timetableId}`);
      console.log(` Counts      : ${JSON.stringify(result.counts)}`);
      console.log('======================================================\n');
    } catch (err) {
      console.error('[SISTec-R Seed] Failed:', err);
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
  })();
}
