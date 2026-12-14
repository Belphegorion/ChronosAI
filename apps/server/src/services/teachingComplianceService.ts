import {
  AcademicYear,
  Cohort,
  Course,
  CourseOffering,
  Educator,
  Institution,
  Term,
  Timetable,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { resolveDateRange, isValidObjectId } from './calendarProjectionService.js';

export interface TeachingComplianceParams {
  academicYearId?: string;
  termId?: string;
  timetableId?: string;
  from?: string;
  to?: string;
  cohortId?: string;
  educatorId?: string;
  departmentId?: string;
  redisUrl?: string;
}

export interface CompensatoryCandidate {
  dateKey: string;
  isoWeekday: number;
  currentClassification: string;
  suggestedFollowDayOfWeek: number;
  estimatedRecoveredSessions: number;
  reason: string;
}

export interface CohortComplianceRow {
  cohortId: string;
  cohortCode: string;
  cohortName: string;
  scheduledHours: number;
  requiredHours: number;
  lostHours: number;
  compensatoryHours: number;
  shortfallHours: number;
  compliant: boolean;
}

export interface CourseComplianceRow {
  courseId: string;
  courseCode: string;
  courseName: string;
  weeklyRequiredSlots: number;
  requiredHours: number;
  projectedHours: number;
  lostHours: number;
  shortfallHours: number;
  compliant: boolean;
}

export interface EducatorComplianceRow {
  educatorId: string;
  employeeCode: string;
  educatorName: string;
  projectedSessions: number;
  projectedHours: number;
  lostHours: number;
  compensatoryHours: number;
}

export interface TeachingComplianceReport {
  range: { from: string; to: string };
  academicYear?: { id: string; name: string; minTeachingDays: number };
  term?: { id: string; name: string; code: string; minTeachingDays: number; minTeachingWeeks: number };
  halfDayTeachingWeight: number;
  dayCounts: {
    totalCalendarDays: number;
    effectiveTeachingDays: number;
    fullWorkingDays: number;
    halfWorkingDays: number;
    weeklyOffDays: number;
    alternatingOffDays: number;
    holidayDays: number;
    restrictedHolidayDays: number;
    vacationDays: number;
    examDays: number;
    instituteEventDays: number;
    compensatoryDays: number;
    minTeachingDaysRequired: number;
    shortfallDays: number;
    compliant: boolean;
  };
  cohorts: CohortComplianceRow[];
  courses: CourseComplianceRow[];
  educators: EducatorComplianceRow[];
  compensatorySuggestions: CompensatoryCandidate[];
  lostSessionsByWeekday: Record<number, number>;
}

const WEEKDAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function evaluateTeachingCompliance(
  institutionId: string,
  params: TeachingComplianceParams
): Promise<TeachingComplianceReport> {
  return TenantContext.run(institutionId, async () => {
    const inst = await Institution.findById(institutionId).lean();
    if (!inst) {
      throw new Error('Institution not found');
    }

    let termDoc = isValidObjectId(params.termId)
      ? await Term.findOne({ _id: params.termId, institutionId }).lean()
      : null;

    let yearDoc = isValidObjectId(params.academicYearId)
      ? await AcademicYear.findOne({ _id: params.academicYearId, institutionId }).lean()
      : null;

    if (!yearDoc && termDoc) {
      yearDoc = await AcademicYear.findOne({ _id: termDoc.academicYearId, institutionId }).lean();
    }
    if (!yearDoc) {
      yearDoc =
        (await AcademicYear.findOne({ institutionId, status: 'ACTIVE' }).lean()) ||
        (await AcademicYear.findOne({ institutionId }).sort({ startDateKey: -1 }).lean());
    }
    if (!termDoc && yearDoc) {
      termDoc =
        (await Term.findOne({ institutionId, academicYearId: yearDoc._id, status: 'ACTIVE' }).lean()) ||
        (await Term.findOne({ institutionId, academicYearId: yearDoc._id }).sort({ startDateKey: 1 }).lean());
    }

    const from = params.from || termDoc?.startDateKey || yearDoc?.startDateKey || '2026-01-01';
    const to = params.to || termDoc?.endDateKey || yearDoc?.endDateKey || '2026-12-31';

    const projection = await resolveDateRange(institutionId, {
      from,
      to,
      academicYearId: yearDoc?._id?.toString(),
      termId: termDoc?._id?.toString(),
      timetableId: params.timetableId,
      cohortId: params.cohortId,
      educatorId: params.educatorId,
      departmentId: params.departmentId,
      includeSessions: true,
      redisUrl: params.redisUrl,
    });

    const slotHours = (projection.timeConfig?.slotMinutes ?? 60) / 60;
    const halfDayWeight = projection.workingWeekConfig.halfDayTeachingWeight ?? 1.0;

    // Fetch offerings, courses, cohorts, educators to compute required benchmarks
    const [offerings, courses, cohorts, educators, activeTimetable] = await Promise.all([
      CourseOffering.find({ institutionId }).lean(),
      Course.find({ institutionId }).lean(),
      Cohort.find(params.departmentId ? { institutionId, departmentId: params.departmentId } : { institutionId }).lean(),
      Educator.find(params.departmentId ? { institutionId, departmentId: params.departmentId } : { institutionId }).lean(),
      isValidObjectId(params.timetableId)
        ? Timetable.findOne({ _id: params.timetableId, institutionId }).lean()
        : Timetable.findOne({ institutionId, status: 'PUBLISHED' })
            .sort({ version: -1 })
            .lean(),
    ]);

    const timetable =
      activeTimetable ||
      (await Timetable.findOne({ institutionId }).sort({ version: -1 }).lean());

    const courseMap = new Map(courses.map((c) => [c._id.toString(), c]));
    const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));
    const educatorMap = new Map(educators.map((e) => [e._id.toString(), e]));

    // Tally days
    let effectiveTeachingDays = 0;
    let fullWorkingDays = 0;
    let halfWorkingDays = 0;
    let weeklyOffDays = 0;
    let alternatingOffDays = 0;
    let holidayDays = 0;
    let restrictedHolidayDays = 0;
    let vacationDays = 0;
    let examDays = 0;
    let instituteEventDays = 0;
    let compensatoryDays = 0;

    const cohortStats = new Map<
      string,
      { scheduledHours: number; lostHours: number; compensatoryHours: number }
    >();
    const courseStats = new Map<string, { projectedHours: number; lostHours: number }>();
    const educatorStats = new Map<
      string,
      { projectedSessions: number; projectedHours: number; lostHours: number; compensatoryHours: number }
    >();
    const lostSessionsByWeekday: Record<number, number> = {
      1: 0,
      2: 0,
      3: 0,
      4: 0,
      5: 0,
      6: 0,
      7: 0,
    };

    for (const day of projection.days) {
      if (day.isWorkingDay) {
        effectiveTeachingDays += day.teachingWeight;
      }

      switch (day.classification) {
        case 'WORKING_FULL':
          fullWorkingDays += 1;
          break;
        case 'WORKING_HALF':
          halfWorkingDays += 1;
          break;
        case 'WEEKLY_OFF':
          weeklyOffDays += 1;
          break;
        case 'ALTERNATING_OFF':
          alternatingOffDays += 1;
          break;
        case 'HOLIDAY':
          holidayDays += 1;
          break;
        case 'RESTRICTED_HOLIDAY':
          restrictedHolidayDays += 1;
          break;
        case 'VACATION':
          vacationDays += 1;
          break;
        case 'EXAM':
          examDays += 1;
          break;
        case 'INSTITUTE_EVENT':
          instituteEventDays += 1;
          break;
        case 'COMPENSATORY':
          compensatoryDays += 1;
          break;
      }
      if (day.classification !== 'EXAM' && (day.examSessions?.length || 0) > 0) {
        examDays += 1;
      }

      for (const s of day.sessions) {
        const hrs = (s.duration || 1) * slotHours;
        const cEntry = cohortStats.get(s.cohortId) || {
          scheduledHours: 0,
          lostHours: 0,
          compensatoryHours: 0,
        };
        cEntry.scheduledHours += hrs;
        if (s.isCompensatory || day.isCompensatory) {
          cEntry.compensatoryHours += hrs;
        }
        cohortStats.set(s.cohortId, cEntry);

        const crEntry = courseStats.get(s.courseId) || { projectedHours: 0, lostHours: 0 };
        crEntry.projectedHours += hrs;
        courseStats.set(s.courseId, crEntry);

        const edEntry = educatorStats.get(s.educatorId) || {
          projectedSessions: 0,
          projectedHours: 0,
          lostHours: 0,
          compensatoryHours: 0,
        };
        edEntry.projectedSessions += 1;
        edEntry.projectedHours += hrs;
        if (s.isCompensatory || day.isCompensatory) {
          edEntry.compensatoryHours += hrs;
        }
        educatorStats.set(s.educatorId, edEntry);
      }

      for (const cs of day.cancelledSessions) {
        const hrs = (cs.duration || 1) * slotHours;
        lostSessionsByWeekday[day.isoWeekday] = (lostSessionsByWeekday[day.isoWeekday] || 0) + 1;

        const cEntry = cohortStats.get(cs.cohortId) || {
          scheduledHours: 0,
          lostHours: 0,
          compensatoryHours: 0,
        };
        cEntry.lostHours += hrs;
        cohortStats.set(cs.cohortId, cEntry);

        const crEntry = courseStats.get(cs.courseId) || { projectedHours: 0, lostHours: 0 };
        crEntry.lostHours += hrs;
        courseStats.set(cs.courseId, crEntry);

        const edEntry = educatorStats.get(cs.educatorId) || {
          projectedSessions: 0,
          projectedHours: 0,
          lostHours: 0,
          compensatoryHours: 0,
        };
        edEntry.lostHours += hrs;
        educatorStats.set(cs.educatorId, edEntry);
      }
    }

    const effectiveWeeks = termDoc?.minTeachingWeeks || Math.max(1, Math.round(projection.days.length / 7));

    // Calculate required hours from offerings for cohorts & courses
    const cohortReqHours = new Map<string, number>();
    const courseReqWeeklySlots = new Map<string, number>();
    const courseReqHours = new Map<string, number>();

    for (const off of offerings) {
      const cId = off.cohortId.toString();
      const crId = off.courseId.toString();
      if (params.cohortId && cId !== params.cohortId) continue;
      if (params.educatorId && off.educatorId.toString() !== params.educatorId) continue;
      if (params.departmentId && !cohortMap.has(cId)) continue;

      const weeklyHours = off.sessionsPerWeek * off.sessionDurationSlots * slotHours;
      const termHrs = weeklyHours * effectiveWeeks;
      cohortReqHours.set(cId, (cohortReqHours.get(cId) || 0) + termHrs);
      courseReqWeeklySlots.set(crId, (courseReqWeeklySlots.get(crId) || 0) + off.sessionsPerWeek * off.sessionDurationSlots);
      courseReqHours.set(crId, (courseReqHours.get(crId) || 0) + termHrs);
    }

    const cohortRows: CohortComplianceRow[] = Array.from(
      new Set([...cohortReqHours.keys(), ...cohortStats.keys()])
    )
      .filter((id) => !params.cohortId || id === params.cohortId)
      .map((cohortId) => {
        const doc = cohortMap.get(cohortId);
        const st = cohortStats.get(cohortId) || { scheduledHours: 0, lostHours: 0, compensatoryHours: 0 };
        const requiredHours = round2(cohortReqHours.get(cohortId) || 0);
        const scheduledHours = round2(st.scheduledHours);
        const shortfallHours = round2(Math.max(0, requiredHours - scheduledHours));
        return {
          cohortId,
          cohortCode: doc?.code || cohortId,
          cohortName: doc?.name || 'Cohort',
          scheduledHours,
          requiredHours,
          lostHours: round2(st.lostHours),
          compensatoryHours: round2(st.compensatoryHours),
          shortfallHours,
          compliant: shortfallHours <= 0.01,
        };
      })
      .sort((a, b) => b.shortfallHours - a.shortfallHours);

    const courseRows: CourseComplianceRow[] = Array.from(
      new Set([...courseReqHours.keys(), ...courseStats.keys()])
    )
      .map((courseId) => {
        const doc = courseMap.get(courseId);
        const st = courseStats.get(courseId) || { projectedHours: 0, lostHours: 0 };
        const requiredHours = round2(courseReqHours.get(courseId) || 0);
        const projectedHours = round2(st.projectedHours);
        const shortfallHours = round2(Math.max(0, requiredHours - projectedHours));
        return {
          courseId,
          courseCode: doc?.code || courseId,
          courseName: doc?.name || 'Course',
          weeklyRequiredSlots:
            courseReqWeeklySlots.get(courseId) ||
            (doc ? doc.lectureHours + doc.tutorialHours + doc.practicalHours : 0),
          requiredHours,
          projectedHours,
          lostHours: round2(st.lostHours),
          shortfallHours,
          compliant: shortfallHours <= 0.01,
        };
      })
      .sort((a, b) => b.shortfallHours - a.shortfallHours);

    const educatorRows: EducatorComplianceRow[] = Array.from(
      new Set([...educatorStats.keys(), ...educatorMap.keys()])
    )
      .filter((id) => !params.educatorId || id === params.educatorId)
      .map((educatorId) => {
        const doc = educatorMap.get(educatorId);
        const st = educatorStats.get(educatorId) || {
          projectedSessions: 0,
          projectedHours: 0,
          lostHours: 0,
          compensatoryHours: 0,
        };
        return {
          educatorId,
          employeeCode: doc?.employeeCode || educatorId,
          educatorName: doc?.name || 'Educator',
          projectedSessions: st.projectedSessions,
          projectedHours: round2(st.projectedHours),
          lostHours: round2(st.lostHours),
          compensatoryHours: round2(st.compensatoryHours),
        };
      })
      .sort((a, b) => b.projectedHours - a.projectedHours);

    const minRequired =
      params.termId && termDoc
        ? termDoc.minTeachingDays
        : yearDoc?.minTeachingDays || termDoc?.minTeachingDays || 180;

    const shortfallDays = round2(Math.max(0, minRequired - round2(effectiveTeachingDays)));

    // Rank weekday suffering the most holiday cancellations so compensatory make-up days follow it
    const sessionsByTemplateWeekday = new Map<number, number>();
    for (const s of timetable?.sessions || []) {
      const wd = Number((s as any).day || 1);
      sessionsByTemplateWeekday.set(wd, (sessionsByTemplateWeekday.get(wd) || 0) + 1);
    }
    const mostImpactedWeekday =
      Object.entries(lostSessionsByWeekday)
        .filter(([wd]) => Number(wd) >= 1 && Number(wd) <= 6)
        .sort((a, b) => b[1] - a[1])[0]?.[0] || '1';
    const suggestedFollowDay = Number(mostImpactedWeekday);
    const recoveredCount = sessionsByTemplateWeekday.get(suggestedFollowDay) || 4;

    const compensatorySuggestions: CompensatoryCandidate[] = [];
    const desiredCount = Math.min(12, Math.max(4, Math.ceil(shortfallDays) + 2));

    // Rank candidate dates: ALTERNATING_OFF Saturdays first, then non-Sunday WEEKLY_OFF, then spare INSTITUTE_EVENT, then Sunday last
    const candidatePriority = (d: (typeof projection.days)[number]): number => {
      if (d.classification === 'ALTERNATING_OFF' && d.isoWeekday === 6) return 1;
      if (d.classification === 'WEEKLY_OFF' && d.isoWeekday === 6) return 2;
      if (d.classification === 'ALTERNATING_OFF') return 3;
      if (d.classification === 'WEEKLY_OFF' && d.isoWeekday !== 7) return 4;
      if (d.classification === 'RESTRICTED_HOLIDAY') return 5;
      return 99;
    };

    const rankedDays = projection.days
      .map((d) => ({ day: d, priority: candidatePriority(d) }))
      .filter((x) => x.priority < 99)
      .sort((a, b) => a.priority - b.priority || a.day.dateKey.localeCompare(b.day.dateKey));

    for (const { day } of rankedDays.slice(0, desiredCount)) {
      const dayLabel = WEEKDAY_NAMES[day.isoWeekday] || `Day ${day.isoWeekday}`;
      const followLabel = WEEKDAY_NAMES[suggestedFollowDay] || `Day ${suggestedFollowDay}`;
      compensatorySuggestions.push({
        dateKey: day.dateKey,
        isoWeekday: day.isoWeekday,
        currentClassification: day.classification,
        suggestedFollowDayOfWeek: suggestedFollowDay,
        estimatedRecoveredSessions: recoveredCount,
        reason: `${dayLabel} (${day.classification.replace('_', ' ').toLowerCase()}) available to run ${followLabel} timetable`,
      });
    }

    return {
      range: { from, to },
      academicYear: yearDoc
        ? {
            id: yearDoc._id.toString(),
            name: yearDoc.name,
            minTeachingDays: yearDoc.minTeachingDays,
          }
        : undefined,
      term: termDoc
        ? {
            id: termDoc._id.toString(),
            name: termDoc.name,
            code: termDoc.code,
            minTeachingDays: termDoc.minTeachingDays,
            minTeachingWeeks: termDoc.minTeachingWeeks,
          }
        : undefined,
      halfDayTeachingWeight: halfDayWeight,
      dayCounts: {
        totalCalendarDays: projection.days.length,
        effectiveTeachingDays: round2(effectiveTeachingDays),
        fullWorkingDays,
        halfWorkingDays,
        weeklyOffDays,
        alternatingOffDays,
        holidayDays,
        restrictedHolidayDays,
        vacationDays,
        examDays,
        instituteEventDays,
        compensatoryDays,
        minTeachingDaysRequired: minRequired,
        shortfallDays,
        compliant: shortfallDays <= 0,
      },
      cohorts: cohortRows,
      courses: courseRows,
      educators: educatorRows,
      compensatorySuggestions,
      lostSessionsByWeekday,
    };
  });
}
