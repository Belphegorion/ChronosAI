import mongoose, { Types } from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AcademicYear,
  CalendarEvent,
  Cohort,
  Course,
  CourseOffering,
  Department,
  Educator,
  Institution,
  LeaveBalance,
  LeaveRequest,
  Program,
  StudentGroup,
  SubstitutionAssignment,
  Term,
  Timetable,
  TimetableSlot,
  User,
  Venue,
  VenueType,
} from '../apps/server/src/models/index.js';
import { TenantContext } from '../apps/server/src/tenancy/tenantContext.js';
import { hashPassword } from '../apps/server/src/utils/crypto.js';
import { ensureDefaultLeavePolicies } from '../apps/server/src/services/leavePolicyService.js';
import { parseDateKeyToUtcDate } from '../apps/server/src/utils/dateKeys.js';
import { migration0001 } from '../apps/server/src/db/migrations/0001_normalize_timeconfig_and_session_aliases.js';
import { migration0002 } from '../apps/server/src/db/migrations/0002_sync_optimized_indexes.js';
import { migration0003 } from '../apps/server/src/db/migrations/0003_backfill_generation_runs_and_slots.js';
import { migration0004 } from '../apps/server/src/db/migrations/0004_calendar_and_working_week.js';
import { migration0005 } from '../apps/server/src/db/migrations/0005_educator_optional_email_and_imports.js';
import { migration0006 } from '../apps/server/src/db/migrations/0006_teacher_leave_and_substitutions.js';
import { migration0007 } from '../apps/server/src/db/migrations/0007_leave_occupancy_and_ledger.js';
import { migration0008 } from '../apps/server/src/db/migrations/0008_timetableslot_educator_index.js';

export const AUDIT_MONGODB_URI =
  process.env.AUDIT_MONGODB_URI || 'mongodb://localhost:27017/chronosai_audit';

export interface SeededTenantInfo {
  institutionId: string;
  institutionCode: string;
  adminTokenPayload: { userId: string; email: string };
  hodTokenPayload: { userId: string; email: string; departmentId: string };
  teacherTokenPayload: { userId: string; email: string; educatorId: string; departmentId: string };
  coordinatorTokenPayload: { userId: string; email: string };
  viewerTokenPayload: { userId: string; email: string };
  departmentIds: string[];
  programIds: string[];
  cohortIds: string[];
  venueIds: string[];
  educatorIds: string[];
  courseIds: string[];
  offeringIds: string[];
  timetableId: string;
  academicYearId: string;
  termIds: string[];
  leaveRequestIds: string[];
}

export async function runAllAuditMigrations(dbUri = AUDIT_MONGODB_URI) {
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(dbUri);
  }
  const db = mongoose.connection.db!;
  await migration0001.up(db);
  await migration0002.up(db);
  await migration0003.up(db);
  await migration0004.up(db);
  await migration0005.up(db);
  await migration0006.up(db);
  await migration0007.up(db);
  await migration0008.up(db);
}

async function seedTenantScale(opts: {
  name: string;
  code: string;
  slug: string;
  deptCount: number;
  educatorsPerDept: number;
  cohortsPerDept: number;
  venuesTotal: number;
  coursesPerDept: number;
  leaveRequestsCount: number;
  extraEventsCount: number;
  passwordHash: string;
}): Promise<SeededTenantInfo> {
  const inst = await Institution.create({
    name: opts.name,
    code: opts.code,
    slug: opts.slug,
    onboardingStatus: 'COMPLETE',
    timezone: 'Asia/Kolkata',
    academicYear: '2026-27',
    term: 'ODD',
    leaveEnabled: true,
    leaveSettings: {
      multiTierThresholdDays: 5,
      allowPeerSubstituteSuggestion: true,
      requireCoverageBeforeApproval: false,
      maxSubstitutionsPerTeacherPerWeek: 4,
      substitutionWeights: {
        departmentMatch: 30,
        courseQualification: 40,
        cohortFamiliarity: 20,
        loadFairness: 20,
        consecutivePenalty: 15,
      },
    },
    timeConfig: {
      workingDays: [1, 2, 3, 4, 5, 6],
      dayStartTime: '09:00',
      periodDurationMinutes: 60,
      slotsPerDay: 7,
      breaks: [{ label: 'Lunch Break', afterSlot: 4, minutes: 45 }],
      workingWeekPolicy: {
        dayConfigs: {
          1: { dayType: 'FULL' },
          2: { dayType: 'FULL' },
          3: { dayType: 'FULL' },
          4: { dayType: 'FULL' },
          5: { dayType: 'FULL' },
          6: { dayType: 'HALF', halfDayMaxSlots: 4 },
          7: { dayType: 'HOLIDAY' },
        },
        saturdayRule: 'SECOND_AND_FOURTH_OFF',
        scheduleMode: 'WEEKDAY_FIXED',
      },
    },
  });

  const institutionId = inst._id.toString();

  return TenantContext.run(
    institutionId,
    async () => {
      const policies = await ensureDefaultLeavePolicies(institutionId);
      const clPolicy = policies.find((p) => p.code === 'CL')!;
      const slPolicy = policies.find((p) => p.code === 'SL')!;

      // Venue Types
      const [vtLecture, vtLab] = await VenueType.insertMany([
        { institutionId: inst._id, code: 'LH', name: 'Lecture Hall' },
        { institutionId: inst._id, code: 'CLAB', name: 'Computing Lab' },
      ]);

      const depts = await Department.insertMany(
        Array.from({ length: opts.deptCount }, (_, i) => ({
          institutionId: inst._id,
          code: `DEPT${i + 1}`,
          name: `Department of Engineering ${i + 1}`,
        }))
      );

      const programs = await Program.insertMany(
        depts.map((d, i) => ({
          institutionId: inst._id,
          code: `BTECH-D${i + 1}`,
          name: `B.Tech Program ${i + 1}`,
          departmentId: d._id,
          durationYears: 4,
        }))
      );

      const actualVenuesTotal = Math.max(opts.venuesTotal, opts.deptCount * opts.cohortsPerDept + 4);
      const venues = await Venue.insertMany(
        Array.from({ length: actualVenuesTotal }, (_, i) => ({
          institutionId: inst._id,
          code: i % 4 === 0 ? `LAB-${i + 1}` : `ROOM-${101 + i}`,
          name: i % 4 === 0 ? `Laboratory ${i + 1}` : `Lecture Room ${101 + i}`,
          building: `Block ${String.fromCharCode(65 + (i % 3))}`,
          floor: (i % 3) + 1,
          venueTypeId: i % 4 === 0 ? vtLab._id : vtLecture._id,
          capacity: i % 4 === 0 ? 35 : 70,
          isSpare: i >= actualVenuesTotal - 4,
        }))
      );

      const educatorsDocs: any[] = [];
      for (let d = 0; d < depts.length; d++) {
        for (let e = 0; e < opts.educatorsPerDept; e++) {
          const idx = d * opts.educatorsPerDept + e + 1;
          educatorsDocs.push({
            institutionId: inst._id,
            employeeCode: `${opts.code}-EMP${String(idx).padStart(3, '0')}`,
            name: `Prof. Faculty ${opts.code} ${idx}`,
            email: e % 3 === 2 ? undefined : `fac${idx}@${opts.slug}.edu`,
            departmentId: depts[d]._id,
            maxHoursPerDay: 6,
            maxHoursPerWeek: 24,
            employmentType: 'PERMANENT',
            leaveEligible: true,
          });
        }
      }
      const educators = await Educator.insertMany(educatorsDocs);

      // Users across all roles
      const adminUser = await User.create({
        institutionId: inst._id,
        email: `admin@${opts.slug}.edu`,
        passwordHash: opts.passwordHash,
        name: `${opts.code} Admin`,
        role: 'ADMIN',
        emailVerified: true,
        accountStatus: 'ACTIVE',
      });
      const coordUser = await User.create({
        institutionId: inst._id,
        email: `coord@${opts.slug}.edu`,
        passwordHash: opts.passwordHash,
        name: `${opts.code} Coordinator`,
        role: 'COORDINATOR',
        emailVerified: true,
        accountStatus: 'ACTIVE',
      });
      const hodUser = await User.create({
        institutionId: inst._id,
        email: `hod@${opts.slug}.edu`,
        passwordHash: opts.passwordHash,
        name: `${opts.code} HOD`,
        role: 'HOD',
        departmentId: depts[0]._id,
        educatorId: educators[0]._id,
        emailVerified: true,
        accountStatus: 'ACTIVE',
      });
      const teacherUser = await User.create({
        institutionId: inst._id,
        email: `teacher1@${opts.slug}.edu`,
        passwordHash: opts.passwordHash,
        name: educators[1].name,
        role: 'TEACHER',
        departmentId: depts[0]._id,
        educatorId: educators[1]._id,
        emailVerified: true,
        accountStatus: 'ACTIVE',
        mustChangePassword: false,
      });
      await Educator.updateOne({ _id: educators[0]._id }, { $set: { userId: hodUser._id } });
      await Educator.updateOne({ _id: educators[1]._id }, { $set: { userId: teacherUser._id } });

      const viewerUser = await User.create({
        institutionId: inst._id,
        email: `viewer@${opts.slug}.edu`,
        passwordHash: opts.passwordHash,
        name: `${opts.code} Viewer`,
        role: 'VIEWER',
        emailVerified: true,
        accountStatus: 'ACTIVE',
      });

      // Cohorts + StudentGroups
      const cohortPayloads: any[] = [];
      for (let d = 0; d < depts.length; d++) {
        for (let c = 0; c < opts.cohortsPerDept; c++) {
          const sem = ((c % 4) * 2) + 1;
          cohortPayloads.push({
            institutionId: inst._id,
            code: `D${d + 1}-C${c + 1}`,
            name: `Dept ${d + 1} Section ${c + 1}`,
            programId: programs[d]._id,
            departmentId: depts[d]._id,
            academicYear: Math.ceil(sem / 2),
            semester: sem,
            section: String.fromCharCode(65 + (c % 26)),
            headcount: 60,
          });
        }
      }
      const cohorts = await Cohort.insertMany(cohortPayloads);
      const sgPayloads: any[] = [];
      for (const coh of cohorts) {
        sgPayloads.push({
          institutionId: inst._id,
          code: `${coh.code}-ALL`,
          name: `${coh.name} Full Batch`,
          cohortId: coh._id,
          headcount: 60,
        });
      }
      const studentGroups = await StudentGroup.insertMany(sgPayloads);

      // Courses
      const coursePayloads: any[] = [];
      for (let d = 0; d < depts.length; d++) {
        for (let k = 0; k < opts.coursesPerDept; k++) {
          const isLab = k % 5 === 4;
          coursePayloads.push({
            institutionId: inst._id,
            code: `D${d + 1}SUB${100 + k}`,
            name: `Subject ${d + 1}-${k + 1}`,
            departmentId: depts[d]._id,
            type: isLab ? 'LAB' : 'THEORY',
            lectureHours: isLab ? 0 : 3,
            tutorialHours: 0,
            practicalHours: isLab ? 2 : 0,
            requiredVenueTypeId: isLab ? vtLab._id : vtLecture._id,
          });
        }
      }
      const courses = await Course.insertMany(coursePayloads);

      // Bind educator qualifications
      const qualBulk = educators.map((ed, idx) => ({
        updateOne: {
          filter: { _id: ed._id },
          update: {
            $set: {
              qualifiedCourseIds: [
                courses[idx % courses.length]._id,
                courses[(idx + 1) % courses.length]._id,
              ],
            },
          },
        },
      }));
      if (qualBulk.length > 0) await Educator.bulkWrite(qualBulk);

      // Offerings + Published Timetable + Slots (clash-free diagonal schedule)
      const offeringPayloads: any[] = [];
      const sessions: any[] = [];
      for (let i = 0; i < cohorts.length; i++) {
        const dIdx = Math.floor(i / opts.cohortsPerDept);
        const coh = cohorts[i];
        const sg = studentGroups[i];
        for (let s = 0; s < 5; s++) {
          const course = courses[(dIdx * opts.coursesPerDept + ((i + s) % opts.coursesPerDept)) % courses.length];
          // Injectively assign educator and venue on day = s + 1 so neither collides across cohorts
          const educator = educators[(i + s) % educators.length];
          const venue = venues[i];
          const offeringId = new Types.ObjectId();
          const isLab = course.type === 'LAB';
          offeringPayloads.push({
            _id: offeringId,
            institutionId: inst._id,
            cohortId: coh._id,
            studentGroupId: sg._id,
            courseId: course._id,
            educatorId: educator._id,
            requiredVenueTypeId: course.requiredVenueTypeId,
            sessionsPerWeek: isLab ? 1 : 3,
            sessionDurationSlots: isLab ? 2 : 1,
          });
          const day = s + 1;
          const slot = (i % 6) + 1;
          sessions.push({
            _id: new Types.ObjectId(),
            courseOfferingId: offeringId,
            cohortId: coh._id,
            studentGroupId: sg._id,
            courseId: course._id,
            educatorId: educator._id,
            venueId: venue._id,
            day,
            slot,
            duration: 1,
            sessionType: isLab ? 'PRACTICAL' : 'LECTURE',
          });
        }
      }
      await CourseOffering.insertMany(offeringPayloads);

      const timetable = await Timetable.create({
        institutionId: inst._id,
        academicYear: '2026-27',
        term: 'ODD',
        version: 1,
        status: 'PUBLISHED',
        sessions,
        metrics: { solverStatus: 'OPTIMAL', solveTimeMs: 42 },
        publishedAt: new Date(),
        publishedBy: adminUser._id,
      });

      const existingSlots = await TimetableSlot.countDocuments({ timetableId: timetable._id });
      if (existingSlots === 0) {
        await TimetableSlot.insertMany(
          sessions.map((s) => ({
            institutionId: inst._id,
            timetableId: timetable._id,
            sessionId: s._id,
            courseOfferingId: s.courseOfferingId,
            day: s.day,
            period: s.slot,
            sessionStartSlot: s.slot,
            sessionDuration: s.duration,
            sessionType: s.sessionType,
            cohortId: s.cohortId,
            studentGroupId: s.studentGroupId,
            courseId: s.courseId,
            educatorId: s.educatorId,
            venueId: s.venueId,
          }))
        );
      }

      // Academic year + 2 Terms + full year calendar events
      const ay = await AcademicYear.create({
        institutionId: inst._id,
        name: '2026-27',
        startDate: parseDateKeyToUtcDate('2026-07-01'),
        endDate: parseDateKeyToUtcDate('2027-06-30'),
        startDateKey: '2026-07-01',
        endDateKey: '2027-06-30',
        status: 'ACTIVE',
        minTeachingDays: 180,
        regulatoryPreset: 'UGC_AICTE_INDIA',
      });

      const [termOdd, termEven] = await Term.insertMany([
        {
          institutionId: inst._id,
          academicYearId: ay._id,
          name: 'ODD Semester',
          code: 'ODD',
          startDate: parseDateKeyToUtcDate('2026-07-06'),
          endDate: parseDateKeyToUtcDate('2026-12-20'),
          startDateKey: '2026-07-06',
          endDateKey: '2026-12-20',
          minTeachingDays: 90,
          status: 'ACTIVE',
        },
        {
          institutionId: inst._id,
          academicYearId: ay._id,
          name: 'EVEN Semester',
          code: 'EVEN',
          startDate: parseDateKeyToUtcDate('2027-01-04'),
          endDate: parseDateKeyToUtcDate('2027-05-30'),
          startDateKey: '2027-01-04',
          endDateKey: '2027-05-30',
          minTeachingDays: 90,
          status: 'DRAFT',
        },
      ]);

      const baseEvents = [
        { title: 'Independence Day', type: 'HOLIDAY', start: '2026-08-15', end: '2026-08-15', affectsTeaching: true },
        { title: 'Gandhi Jayanti', type: 'HOLIDAY', start: '2026-10-02', end: '2026-10-02', affectsTeaching: true },
        { title: 'Diwali Vacation', type: 'VACATION', start: '2026-11-08', end: '2026-11-12', affectsTeaching: true },
        { title: 'Restricted Holiday Festival', type: 'RESTRICTED_HOLIDAY', start: '2026-10-19', end: '2026-10-19', affectsTeaching: false },
        { title: 'Mid-Sem Exams', type: 'EXAM', start: '2026-09-21', end: '2026-09-25', affectsTeaching: true },
        { title: 'Winter Break', type: 'VACATION', start: '2026-12-24', end: '2027-01-02', affectsTeaching: true },
        { title: 'Republic Day', type: 'HOLIDAY', start: '2027-01-26', end: '2027-01-26', affectsTeaching: true },
      ];
      for (let i = 0; i < opts.extraEventsCount; i++) {
        const dayOffset = 1 + (i % 25);
        const month = 7 + (Math.floor(i / 25) % 5);
        const dk = `2026-${String(month).padStart(2, '0')}-${String(dayOffset).padStart(2, '0')}`;
        baseEvents.push({
          title: `Seminar/Workshop ${i + 1}`,
          type: 'INSTITUTE_EVENT',
          start: dk,
          end: dk,
          affectsTeaching: false,
        });
      }
      await CalendarEvent.insertMany(
        baseEvents.map((ev) => ({
          institutionId: inst._id,
          academicYearId: ay._id,
          termId: termOdd._id,
          title: ev.title,
          type: ev.type,
          startDate: parseDateKeyToUtcDate(ev.start),
          endDate: parseDateKeyToUtcDate(ev.end),
          startDateKey: ev.start,
          endDateKey: ev.end,
          affectsTeaching: ev.affectsTeaching,
          scope: 'INSTITUTE',
          source: 'MANUAL',
          confirmationStatus: 'CONFIRMED',
        }))
      );

      // Leave Balances & Leave Requests history
      const balPayloads: any[] = [];
      for (const ed of educators.slice(0, Math.min(educators.length, 40))) {
        balPayloads.push(
          {
            institutionId: inst._id,
            academicYearId: ay._id,
            educatorId: ed._id,
            policyId: clPolicy._id,
            leaveCode: 'CL',
            openingDays: 8,
            accruedDays: 0,
            adjustmentDays: 0,
            pendingDays: 0,
            usedDays: 1,
            version: 1,
          },
          {
            institutionId: inst._id,
            academicYearId: ay._id,
            educatorId: ed._id,
            policyId: slPolicy._id,
            leaveCode: 'SL',
            openingDays: 10,
            accruedDays: 0,
            adjustmentDays: 0,
            pendingDays: 0,
            usedDays: 0,
            version: 1,
          }
        );
      }
      await LeaveBalance.insertMany(balPayloads);

      const leavePayloads: any[] = [];
      for (let i = 0; i < opts.leaveRequestsCount; i++) {
        const ed = educators[(i + 1) % educators.length];
        const status = i % 3 === 0 ? 'PENDING_HOD' : i % 3 === 1 ? 'APPROVED' : 'REJECTED';
        const dNum = 10 + (i % 15);
        const dk = `2026-10-${String(dNum).padStart(2, '0')}`;
        const pol = i % 2 === 0 ? clPolicy : slPolicy;
        const dt = parseDateKeyToUtcDate(dk);
        leavePayloads.push({
          institutionId: inst._id,
          academicYearId: ay._id,
          termId: termOdd._id,
          educatorId: ed._id,
          departmentId: ed.departmentId,
          submittedByUserId: teacherUser._id,
          leaveCode: pol.code,
          policyId: pol._id,
          fromDateKey: dk,
          toDateKey: dk,
          startDate: dt,
          endDate: dt,
          durationMode: 'FULL_DAY',
          dayBreakdown: [
            {
              dateKey: dk,
              dayStatus: 'WORKING_FULL',
              baseWeight: 1,
              countedWeight: 1,
              reason: 'WORKING_DAY',
              impactSlotCount: 1,
            },
          ],
          countedDays: 1,
          reason: `Seeded audit leave #${i + 1}`,
          peerAcceptanceStatus: 'NOT_APPLICABLE',
          status,
          approvals: [],
          impactedSessionCount: 1,
          coveredSessionCount: status === 'APPROVED' ? 1 : 0,
        });
      }
      const createdLeaves = leavePayloads.length > 0 ? await LeaveRequest.insertMany(leavePayloads) : [];

      if (createdLeaves.length > 0) {
        const firstSub = createdLeaves.find((l) => l.status === 'APPROVED');
        if (firstSub) {
          await SubstitutionAssignment.create({
            institutionId: inst._id,
            leaveRequestId: firstSub._id,
            timetableId: timetable._id,
            sessionId: sessions[0]._id,
            leaveEducatorId: firstSub.educatorId,
            dateKey: firstSub.fromDateKey,
            date: parseDateKeyToUtcDate(firstSub.fromDateKey),
            day: sessions[0].day,
            period: Math.max(0, sessions[0].slot - 1),
            sessionDuration: 1,
            courseId: sessions[0].courseId,
            cohortId: sessions[0].cohortId,
            venueId: sessions[0].venueId,
            departmentId: depts[0]._id,
            substituteEducatorId: educators[2]._id,
            status: 'ASSIGNED',
            assignedByUserId: hodUser._id,
            assignedAt: new Date(),
          });
        }
      }

      return {
        institutionId,
        institutionCode: opts.code,
        adminTokenPayload: { userId: adminUser._id.toString(), email: adminUser.email },
        hodTokenPayload: { userId: hodUser._id.toString(), email: hodUser.email, departmentId: depts[0]._id.toString() },
        teacherTokenPayload: {
          userId: teacherUser._id.toString(),
          email: teacherUser.email,
          educatorId: educators[1]._id.toString(),
          departmentId: depts[0]._id.toString(),
        },
        coordinatorTokenPayload: { userId: coordUser._id.toString(), email: coordUser.email },
        viewerTokenPayload: { userId: viewerUser._id.toString(), email: viewerUser.email },
        departmentIds: depts.map((d) => d._id.toString()),
        programIds: programs.map((p) => p._id.toString()),
        cohortIds: cohorts.map((c) => c._id.toString()),
        venueIds: venues.map((v) => v._id.toString()),
        educatorIds: educators.map((e) => e._id.toString()),
        courseIds: courses.map((c) => c._id.toString()),
        offeringIds: offeringPayloads.map((o) => o._id.toString()),
        timetableId: timetable._id.toString(),
        academicYearId: ay._id.toString(),
        termIds: [termOdd._id.toString(), termEven._id.toString()],
        leaveRequestIds: createdLeaves.map((l) => l._id.toString()),
      };
    }
  );
}

export async function seedAuditDatasets(dbUri = AUDIT_MONGODB_URI) {
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(dbUri);
  }
  await mongoose.connection.dropDatabase();
  await runAllAuditMigrations(dbUri);
  const pwHash = await hashPassword('AuditPassphrase#2026!');

  const t0 = Date.now();
  const tenantA = await seedTenantScale({
    name: 'Audit University Campus A (Realistic)',
    code: 'AUDIT-A',
    slug: 'audit-a',
    deptCount: 4,
    educatorsPerDept: 10, // 40 teachers
    cohortsPerDept: 6, // 24 classes
    venuesTotal: 20,
    coursesPerDept: 30, // 120 courses
    leaveRequestsCount: 18,
    extraEventsCount: 15,
    passwordHash: pwHash,
  });
  const tRealisticMs = Date.now() - t0;

  const t1 = Date.now();
  const tenantB = await seedTenantScale({
    name: 'Audit Stress Campus B (10x Scale)',
    code: 'AUDIT-B',
    slug: 'audit-b',
    deptCount: 10,
    educatorsPerDept: 25, // 250 teachers
    cohortsPerDept: 12, // 120 classes
    venuesTotal: 64,
    coursesPerDept: 60, // 600 courses
    leaveRequestsCount: 200,
    extraEventsCount: 100,
    passwordHash: pwHash,
  });
  const tStressMs = Date.now() - t1;

  // Backfill LeaveLedgerEntry & LeaveDayOccupancy locks for seeded balances/requests
  await migration0007.up(mongoose.connection.db!);

  return { tenantA, tenantB, timingsMs: { realisticSeedMs: tRealisticMs, stressSeedMs: tStressMs } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await seedAuditDatasets();
  console.log(JSON.stringify({
    timingsMs: res.timingsMs,
    tenantA: {
      institutionId: res.tenantA.institutionId,
      departments: res.tenantA.departmentIds.length,
      educators: res.tenantA.educatorIds.length,
      cohorts: res.tenantA.cohortIds.length,
      venues: res.tenantA.venueIds.length,
      courses: res.tenantA.courseIds.length,
      offerings: res.tenantA.offeringIds.length,
      leaves: res.tenantA.leaveRequestIds.length,
    },
    tenantB: {
      institutionId: res.tenantB.institutionId,
      departments: res.tenantB.departmentIds.length,
      educators: res.tenantB.educatorIds.length,
      cohorts: res.tenantB.cohortIds.length,
      venues: res.tenantB.venueIds.length,
      courses: res.tenantB.courseIds.length,
      offerings: res.tenantB.offeringIds.length,
      leaves: res.tenantB.leaveRequestIds.length,
    },
  }, null, 2));
  await mongoose.disconnect();
}
