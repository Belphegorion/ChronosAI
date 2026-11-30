import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { cloneDefaultTimeConfig, validateEnv } from '@chronosai/shared-types';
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
  CourseOffering,
  DynamicHODRule,
} from '../models/index.js';
import { connectDatabase, disconnectDatabase } from '../db/connection.js';
import { hashPassword } from '../utils/crypto.js';
import { TenantContext } from '../tenancy/tenantContext.js';

export interface DevSeedSummary {
  institutionId: string;
  institutionCode: string;
  adminEmail: string;
  created: boolean;
}

export async function seedDevCampus(): Promise<DevSeedSummary> {
  const institutionCode = 'DEV-CAMPUS';
  const adminEmail = 'dev-admin@chronosai.local';

  let institution = await Institution.findOne({ code: institutionCode });
  let created = false;

  if (!institution) {
    created = true;
    institution = await Institution.create({
      name: 'ChronosAI Development Campus',
      code: institutionCode,
      slug: 'dev-campus',
      timezone: 'Asia/Kolkata',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: cloneDefaultTimeConfig(),
      terminology: { educator: 'Faculty', cohort: 'Section', venue: 'Classroom' },
      onboarding: { status: 'complete', completedAt: new Date(), draftData: {} },
      isDemo: false,
    });
  }

  const institutionId = institution._id;

  return TenantContext.run(institutionId.toString(), async () => {
    const existingAdmin = await User.findOne({ email: adminEmail }).setOptions({
      skipTenantScoping: true,
    });
    if (!existingAdmin) {
      const passwordHash = await hashPassword('DevSeed@2026!');
      await User.create({
        institutionId,
        email: adminEmail,
        passwordHash,
        name: 'Development Campus Admin',
        role: 'ADMIN',
        emailVerified: true,
      });
    }

    const deptCSE = await Department.findOneAndUpdate(
      { institutionId, code: 'CSE' },
      {
        $setOnInsert: {
          institutionId,
          code: 'CSE',
          name: 'Computer Science & Engineering',
          hodName: 'Dr. Ananya Deshmukh',
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const deptECE = await Department.findOneAndUpdate(
      { institutionId, code: 'ECE' },
      {
        $setOnInsert: {
          institutionId,
          code: 'ECE',
          name: 'Electronics & Communication Engineering',
          hodName: 'Prof. R. Subramanian',
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const progCSE = await Program.findOneAndUpdate(
      { institutionId, code: 'BT-CSE' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptCSE._id,
          code: 'BT-CSE',
          name: 'B.Tech Computer Science & Engineering',
          durationYears: 4,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const progECE = await Program.findOneAndUpdate(
      { institutionId, code: 'BT-ECE' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptECE._id,
          code: 'BT-ECE',
          name: 'B.Tech Electronics & Communication',
          durationYears: 4,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const vtLecture = await VenueType.findOneAndUpdate(
      { institutionId, code: 'LECTURE_HALL' },
      {
        $setOnInsert: {
          institutionId,
          code: 'LECTURE_HALL',
          name: 'Lecture Hall',
          isSpecialized: false,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const vtLab = await VenueType.findOneAndUpdate(
      { institutionId, code: 'COMPUTER_LAB' },
      {
        $setOnInsert: {
          institutionId,
          code: 'COMPUTER_LAB',
          name: 'Computer Laboratory',
          isSpecialized: true,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const vLH101 = await Venue.findOneAndUpdate(
      { institutionId, code: 'LH-101' },
      {
        $setOnInsert: {
          institutionId,
          code: 'LH-101',
          name: 'Turing Lecture Hall',
          building: 'Main Block',
          floor: 1,
          capacity: 80,
          venueTypeId: vtLecture._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const vLH102 = await Venue.findOneAndUpdate(
      { institutionId, code: 'LH-102' },
      {
        $setOnInsert: {
          institutionId,
          code: 'LH-102',
          name: 'Lovelace Lecture Hall',
          building: 'Main Block',
          floor: 1,
          capacity: 80,
          venueTypeId: vtLecture._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const vLab1 = await Venue.findOneAndUpdate(
      { institutionId, code: 'LAB-1' },
      {
        $setOnInsert: {
          institutionId,
          code: 'LAB-1',
          name: 'Systems Computing Lab',
          building: 'Tech Block',
          floor: 2,
          capacity: 40,
          venueTypeId: vtLab._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const cohortCSE3A = await Cohort.findOneAndUpdate(
      { institutionId, code: 'CSE-3A' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptCSE._id,
          programId: progCSE._id,
          code: 'CSE-3A',
          name: 'CSE Year 3 Section A',
          academicYear: 3,
          semester: 5,
          section: 'A',
          headcount: 60,
          baseVenueId: vLH101._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const cohortECE2A = await Cohort.findOneAndUpdate(
      { institutionId, code: 'ECE-2A' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptECE._id,
          programId: progECE._id,
          code: 'ECE-2A',
          name: 'ECE Year 2 Section A',
          academicYear: 2,
          semester: 3,
          section: 'A',
          headcount: 55,
          baseVenueId: vLH102._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const sgCSE3AG1 = await StudentGroup.findOneAndUpdate(
      { institutionId, code: 'CSE-3A-G1' },
      {
        $setOnInsert: {
          institutionId,
          cohortId: cohortCSE3A._id,
          code: 'CSE-3A-G1',
          name: 'CSE-3A Batch 1',
          headcount: 30,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const crsAlgo = await Course.findOneAndUpdate(
      { institutionId, code: 'CS301' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptCSE._id,
          code: 'CS301',
          name: 'Algorithms',
          type: 'THEORY',
          lectureHours: 3,
          tutorialHours: 0,
          practicalHours: 0,
          requiredVenueTypeId: vtLecture._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const crsAlgoLab = await Course.findOneAndUpdate(
      { institutionId, code: 'CS391' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptCSE._id,
          code: 'CS391',
          name: 'Algorithms Lab',
          type: 'LAB',
          lectureHours: 0,
          tutorialHours: 0,
          practicalHours: 2,
          requiredVenueTypeId: vtLab._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const crsSignals = await Course.findOneAndUpdate(
      { institutionId, code: 'EC201' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptECE._id,
          code: 'EC201',
          name: 'Signals & Systems',
          type: 'THEORY',
          lectureHours: 3,
          tutorialHours: 0,
          practicalHours: 0,
          requiredVenueTypeId: vtLecture._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const edu1 = await Educator.findOneAndUpdate(
      { institutionId, employeeCode: 'DEV-EMP-1' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptCSE._id,
          employeeCode: 'DEV-EMP-1',
          name: 'Dr. A. Rao',
          email: 'a.rao@dev.chronosai.local',
          maxHoursPerDay: 4,
          maxHoursPerWeek: 18,
          qualifiedCourseIds: [crsAlgo._id, crsAlgoLab._id],
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const edu2 = await Educator.findOneAndUpdate(
      { institutionId, employeeCode: 'DEV-EMP-2' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptECE._id,
          employeeCode: 'DEV-EMP-2',
          name: 'Prof. P. Sen',
          email: 'p.sen@dev.chronosai.local',
          maxHoursPerDay: 4,
          maxHoursPerWeek: 18,
          qualifiedCourseIds: [crsSignals._id],
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    const offAlgo = await CourseOffering.findOneAndUpdate(
      { institutionId, cohortId: cohortCSE3A._id, courseId: crsAlgo._id },
      {
        $setOnInsert: {
          institutionId,
          cohortId: cohortCSE3A._id,
          courseId: crsAlgo._id,
          educatorId: edu1._id,
          sessionsPerWeek: 3,
          sessionDurationSlots: 1,
          requiredVenueTypeId: vtLecture._id,
          pinnedVenueId: vLH101._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    await CourseOffering.findOneAndUpdate(
      { institutionId, cohortId: cohortCSE3A._id, courseId: crsAlgoLab._id },
      {
        $setOnInsert: {
          institutionId,
          cohortId: cohortCSE3A._id,
          studentGroupId: sgCSE3AG1._id,
          courseId: crsAlgoLab._id,
          educatorId: edu1._id,
          sessionsPerWeek: 1,
          sessionDurationSlots: 2,
          requiredVenueTypeId: vtLab._id,
          pinnedVenueId: vLab1._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    await CourseOffering.findOneAndUpdate(
      { institutionId, cohortId: cohortECE2A._id, courseId: crsSignals._id },
      {
        $setOnInsert: {
          institutionId,
          cohortId: cohortECE2A._id,
          courseId: crsSignals._id,
          educatorId: edu2._id,
          sessionsPerWeek: 3,
          sessionDurationSlots: 1,
          requiredVenueTypeId: vtLecture._id,
          pinnedVenueId: vLH102._id,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    await DynamicHODRule.findOneAndUpdate(
      { institutionId, departmentId: deptCSE._id, name: 'Keep Algorithms Off Monday P1' },
      {
        $setOnInsert: {
          institutionId,
          departmentId: deptCSE._id,
          name: 'Keep Algorithms Off Monday P1',
          ruleType: 'TEMPORAL_BLACKOUT',
          courseOfferingId: offAlgo._id,
          targetDay: 1,
          targetSlot: 0,
          isHard: true,
          active: true,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    return {
      institutionId: institutionId.toString(),
      institutionCode,
      adminEmail,
      created,
    };
  });
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  dotenv.config();
  const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../.env');
  dotenv.config({ path: rootEnv });

  const config = validateEnv(process.env);
  connectDatabase(config.MONGODB_URI, config)
    .then(async () => {
      const summary = await seedDevCampus();
      console.log('[DevSeed] Idempotent dev campus ready:', JSON.stringify(summary));
      await disconnectDatabase();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[DevSeed] Failed:', err);
      await disconnectDatabase().catch(() => undefined);
      process.exit(1);
    });
}
