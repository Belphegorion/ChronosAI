import { Types } from 'mongoose';
import {
  cloneDefaultTimeConfig,
  normalizeWorkingWeekConfig,
  type WorkingWeekConfig,
  type CalendarEventType,
  type CalendarEventScope,
} from '@chronosai/shared-types';
import {
  Institution,
  AcademicYear,
  Term,
  CalendarEvent,
  CalendarDayException,
  ExamTimetable,
  Timetable,
  Course,
  Educator,
  Venue,
  Cohort,
  SubstitutionAssignment,
  LeaveRequest,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import {
  enumerateDateKeys,
  getIsoWeekday,
  getIsoWeekNumber,
  getNthWeekdayOfMonth,
  parseDateKeyToUtcDate,
  daysBetweenDateKeys,
} from '../utils/dateKeys.js';
import {
  getCachedCalendarValue,
  getTenantCalendarCacheVersion,
  setCachedCalendarValue,
} from './calendarCacheService.js';
import { recordCalendarQueryMetric } from '../utils/metrics.js';

export type EffectiveDayClassification =
  | 'WORKING_FULL'
  | 'WORKING_HALF'
  | 'WEEKLY_OFF'
  | 'ALTERNATING_OFF'
  | 'HOLIDAY'
  | 'RESTRICTED_HOLIDAY'
  | 'VACATION'
  | 'EXAM'
  | 'INSTITUTE_EVENT'
  | 'COMPENSATORY';

export interface ProjectedSessionItem {
  id: string;
  baseSessionId?: string;
  courseOfferingId?: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  cohortId: string;
  cohortCode: string;
  cohortName: string;
  educatorId: string;
  educatorName: string;
  educatorCode: string;
  venueId: string;
  venueCode: string;
  venueName: string;
  studentGroupId?: string;
  day: number;
  slot: number;
  duration: number;
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  status: 'RUNNING' | 'CANCELLED' | 'SUBSTITUTED' | 'RESCHEDULED' | 'COMPENSATORY_ADD';
  coverageStatus?: 'NORMAL' | 'ON_LEAVE_UNCOVERED' | 'COVERED_BY_SUBSTITUTE' | 'SUBSTITUTING' | 'CANCELLED';
  substituteEducatorId?: string;
  substituteEducatorName?: string;
  coveringForEducatorId?: string;
  coveringForEducatorName?: string;
  leaveRequestId?: string;
  substitutionAssignmentId?: string;
  cancellationReason?: string;
  isCompensatory?: boolean;
}

export interface ProjectedExamItem {
  examTimetableId: string;
  examTimetableName: string;
  examType: string;
  entryId: string;
  dateKey: string;
  startTime: string;
  endTime: string;
  shiftLabel?: string;
  courseCode: string;
  courseName: string;
  cohortIds: string[];
  cohortCodes: string[];
  venueIds: string[];
  venueCodes: string[];
  invigilatorIds: string[];
  invigilatorNames: string[];
  notes?: string;
}

export interface EffectiveCalendarDay {
  dateKey: string;
  isoWeekday: number;
  termId?: string;
  termName?: string;
  classification: EffectiveDayClassification;
  badgeCode: 'W' | '½' | 'O' | 'H' | 'R' | 'V' | 'E' | 'I' | 'C';
  isWorkingDay: boolean;
  isHalfDay: boolean;
  isCompensatory: boolean;
  teachingWeight: number;
  maxSlotCount: number;
  effectiveTemplateDay?: number;
  dayOrderIndex?: number;
  events: Array<{
    id: string;
    title: string;
    type: CalendarEventType;
    scope: CalendarEventScope;
    scopeIds: string[];
    affectsTeaching: boolean;
    isLunarTentative: boolean;
    source: string;
    overrideConfig?: Record<string, any>;
  }>;
  sessions: ProjectedSessionItem[];
  cancelledSessions: ProjectedSessionItem[];
  compensatorySessions: ProjectedSessionItem[];
  examSessions: ProjectedExamItem[];
  blackoutVenueIds: string[];
  blackoutEducatorIds: string[];
  myLeaveStatus?: 'PENDING' | 'APPROVED';
  myLeaveCode?: string;
  substitutingCount?: number;
}

export interface PreloadedCalendarRangeContext {
  institution?: any;
  academicYearDoc?: any;
  terms?: any[];
  timetableDoc?: any | null;
  courses?: any[];
  cohorts?: any[];
  venues?: any[];
  educators?: any[];
}

export interface ResolveDateRangeParams {
  from: string;
  to: string;
  academicYearId?: string;
  termId?: string;
  timetableId?: string;
  cohortId?: string;
  educatorId?: string;
  venueId?: string;
  departmentId?: string;
  includeSessions?: boolean;
  redisUrl?: string;
  bypassCache?: boolean;
  preloaded?: PreloadedCalendarRangeContext;
}

export interface CalendarRangeProjection {
  from: string;
  to: string;
  academicYear?: { id: string; name: string; startDateKey: string; endDateKey: string; minTeachingDays: number };
  term?: { id: string; name: string; code: string; startDateKey: string; endDateKey: string; minTeachingDays: number; minTeachingWeeks: number };
  workingWeekConfig: WorkingWeekConfig;
  timeConfig: any;
  days: EffectiveCalendarDay[];
  meta: {
    cacheHit: boolean;
    queryCount: number;
    durationMs: number;
    totalDays: number;
  };
}

/**
 * Pure helper evaluating whether an ISO weekday / date is off under alternating Saturday / week rules.
 */
export function evaluateWorkingWeekForDate(
  dateKey: string,
  workingWeek: WorkingWeekConfig,
  slotsPerDay: number
): {
  active: boolean;
  isHalfDay: boolean;
  maxSlotCount: number;
  offReason: 'WEEKLY_OFF' | 'ALTERNATING_OFF' | null;
} {
  const weekday = getIsoWeekday(dateKey);
  const schedule = workingWeek.daySchedules?.find((d) => d.day === weekday);
  const halfConfig = workingWeek.halfDays?.find((h) => h.day === weekday);

  const alt = workingWeek.alternatingWeeks;
  if (alt?.enabled && alt.affectedDay === weekday && alt.pattern !== 'NONE') {
    const nth = getNthWeekdayOfMonth(dateKey);
    const isoWeek = getIsoWeekNumber(dateKey);
    let isOff = false;

    switch (alt.pattern) {
      case 'SECOND_FOURTH_OFF':
        isOff = nth === 2 || nth === 4;
        break;
      case 'FIRST_THIRD_OFF':
        isOff = nth === 1 || nth === 3;
        break;
      case 'FIRST_THIRD_WORKING':
        isOff = nth !== 1 && nth !== 3;
        break;
      case 'ODD_WEEKS_WORKING':
        isOff = isoWeek % 2 === 0;
        break;
      case 'EVEN_WEEKS_WORKING':
        isOff = isoWeek % 2 === 1;
        break;
      case 'CUSTOM_WEEKS_OFF':
        isOff = (alt.offWeeksOfMonth || []).includes(nth);
        break;
      default:
        isOff = false;
    }

    if (isOff) {
      return {
        active: false,
        isHalfDay: false,
        maxSlotCount: 0,
        offReason: 'ALTERNATING_OFF',
      };
    }

    const useHalf = alt.affectedDayMode === 'HALF_DAY' || schedule?.mode === 'HALF_DAY' || Boolean(halfConfig);
    const maxSlots = useHalf
      ? Math.min(slotsPerDay, Math.max(1, alt.halfDayMaxSlots ?? schedule?.maxSlotCount ?? halfConfig?.maxSlotCount ?? Math.ceil(slotsPerDay / 2)))
      : slotsPerDay;
    return {
      active: true,
      isHalfDay: useHalf,
      maxSlotCount: maxSlots,
      offReason: null,
    };
  }

  if (schedule) {
    if (schedule.mode === 'HOLIDAY') {
      return { active: false, isHalfDay: false, maxSlotCount: 0, offReason: 'WEEKLY_OFF' };
    }
    if (schedule.mode === 'HALF_DAY') {
      const maxSlots = Math.min(slotsPerDay, Math.max(1, schedule.maxSlotCount ?? Math.ceil(slotsPerDay / 2)));
      return { active: true, isHalfDay: true, maxSlotCount: maxSlots, offReason: null };
    }
    return { active: true, isHalfDay: false, maxSlotCount: slotsPerDay, offReason: null };
  }

  if (!workingWeek.workingDays.includes(weekday)) {
    return { active: false, isHalfDay: false, maxSlotCount: 0, offReason: 'WEEKLY_OFF' };
  }
  if (halfConfig) {
    return {
      active: true,
      isHalfDay: true,
      maxSlotCount: Math.min(slotsPerDay, Math.max(1, halfConfig.maxSlotCount)),
      offReason: null,
    };
  }
  return { active: true, isHalfDay: false, maxSlotCount: slotsPerDay, offReason: null };
}

/**
 * Pure recurrence matcher for CalendarEvent documents on a specific dateKey.
 */
export function doesEventApplyOnDate(event: any, dateKey: string): boolean {
  const startKey = event.startDateKey;
  const endKey = event.endDateKey;
  const rec = event.recurrence;

  if (!rec || rec.freq === 'NONE') {
    return dateKey >= startKey && dateKey <= endKey;
  }

  if (dateKey < startKey) return false;
  if (rec.untilDateKey && dateKey > rec.untilDateKey) return false;
  if (Array.isArray(rec.exDates) && rec.exDates.includes(dateKey)) return false;

  const interval = Math.max(1, Number(rec.interval || 1));

  if (rec.freq === 'WEEKLY') {
    const targetDays =
      Array.isArray(rec.byWeekDay) && rec.byWeekDay.length > 0
        ? rec.byWeekDay
        : [getIsoWeekday(startKey)];
    const weekday = getIsoWeekday(dateKey);
    if (!targetDays.includes(weekday)) return false;
    const diffDays = daysBetweenDateKeys(startKey, dateKey);
    const diffWeeks = Math.floor(diffDays / 7);
    return diffWeeks % interval === 0;
  }

  if (rec.freq === 'MONTHLY_NTH_WEEKDAY') {
    const targetDays =
      Array.isArray(rec.byWeekDay) && rec.byWeekDay.length > 0
        ? rec.byWeekDay
        : [getIsoWeekday(startKey)];
    const weekday = getIsoWeekday(dateKey);
    if (!targetDays.includes(weekday)) return false;
    const targetNth = rec.nth ?? getNthWeekdayOfMonth(startKey);
    const currentNth = getNthWeekdayOfMonth(dateKey);
    if (targetNth === -1) {
      // Last weekday of month: check if adding 7 days changes month
      const dt = parseDateKeyToUtcDate(dateKey);
      const nextWeek = new Date(dt.getTime() + 7 * 86400000);
      return nextWeek.getUTCMonth() !== dt.getUTCMonth();
    }
    return currentNth === targetNth;
  }

  if (rec.freq === 'YEARLY_FIXED') {
    const startMonthDay = startKey.slice(5); // MM-DD
    const curMonthDay = dateKey.slice(5);
    const startYear = Number(startKey.slice(0, 4));
    const curYear = Number(dateKey.slice(0, 4));
    if ((curYear - startYear) % interval !== 0) return false;
    // Handle Feb 29 in non-leap years -> skip or observe on Feb 28? Standard RFC 5545 skips non-existent Feb 29 unless mapped
    return curMonthDay === startMonthDay;
  }

  return dateKey >= startKey && dateKey <= endKey;
}

/**
 * Deep Module: CalendarProjectionModule
 * Projects weekly base timetables across arbitrary date ranges with zero per-day DB queries.
 */
export async function resolveDateRange(
  institutionId: string,
  params: ResolveDateRangeParams
): Promise<CalendarRangeProjection> {
  const startedAt = performance.now();
  const includeSessions = params.includeSessions !== false;

  const cacheVersion = await getTenantCalendarCacheVersion(institutionId, params.redisUrl);
  const cacheKey = `cal:${institutionId}:v${cacheVersion}:${params.from}:${params.to}:${params.academicYearId || ''}:${params.termId || ''}:${params.timetableId || ''}:${params.cohortId || ''}:${params.educatorId || ''}:${params.venueId || ''}:${params.departmentId || ''}:${includeSessions ? '1' : '0'}`;

  if (!params.bypassCache) {
    const cached = await getCachedCalendarValue<CalendarRangeProjection>(cacheKey, params.redisUrl);
    if (cached) {
      const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
      recordCalendarQueryMetric(durationMs, true);
      return {
        ...cached,
        meta: {
          ...cached.meta,
          cacheHit: true,
          durationMs,
        },
      };
    }
  }

  return TenantContext.run(institutionId, async () => {
    let queryCount = 0;

    // 1. Fetch institution & workingWeekConfig
    let institution = params.preloaded?.institution;
    if (!institution) {
      queryCount++;
      institution = await Institution.findById(institutionId).lean();
    }
    if (!institution) {
      throw new Error(`Institution '${institutionId}' not found.`);
    }

    const timeConfig = institution.timeConfig || cloneDefaultTimeConfig();
    const workingWeekConfig = normalizeWorkingWeekConfig(
      (institution as any).workingWeekConfig,
      timeConfig.days,
      timeConfig.slotsPerDay
    );

    // 2. Resolve AcademicYear & Terms
    let academicYearDoc = params.preloaded?.academicYearDoc;
    if (academicYearDoc === undefined) {
      queryCount++;
      academicYearDoc = params.academicYearId
        ? await AcademicYear.findById(params.academicYearId).lean()
        : (await AcademicYear.findOne({ status: 'ACTIVE' }).lean()) ||
          (await AcademicYear.findOne({}).sort({ startDate: -1 }).lean());
    }

    let terms = params.preloaded?.terms;
    if (terms === undefined) {
      queryCount++;
      terms = academicYearDoc
        ? await Term.find({ academicYearId: academicYearDoc._id }).sort({ startDate: 1 }).lean()
        : await Term.find({}).sort({ startDate: 1 }).lean();
    }

    const activeTerm =
      (params.termId ? terms.find((t) => t._id.toString() === params.termId) : undefined) ||
      terms.find((t) => t.status === 'ACTIVE') ||
      terms[0];

    // 3. Determine date window for Day-Order continuity if Day-Order mode is enabled
    const rangeStart = params.from <= params.to ? params.from : params.to;
    const rangeEnd = params.from <= params.to ? params.to : params.from;
    const dayKeys = enumerateDateKeys(rangeStart, rangeEnd);

    let projectionStart = rangeStart;
    if (workingWeekConfig.dayOrderMode && activeTerm && activeTerm.startDateKey < rangeStart) {
      // Bound lookback cleanly to term start (max 366d)
      projectionStart = activeTerm.startDateKey;
    }

    const queryStartDate = parseDateKeyToUtcDate(projectionStart);
    const queryEndDate = parseDateKeyToUtcDate(rangeEnd);

    // 4. Resolve Timetable (by param, term activeTimetableId, latest PUBLISHED, or latest DRAFT)
    let timetableDoc = params.preloaded?.timetableDoc;
    if (timetableDoc === undefined) {
      queryCount++;
      timetableDoc = params.timetableId
        ? await Timetable.findById(params.timetableId).lean()
        : activeTerm?.activeTimetableId
        ? await Timetable.findById(activeTerm.activeTimetableId).lean()
        : (await Timetable.findOne({ status: 'PUBLISHED' }).sort({ publishedAt: -1, version: -1 }).lean()) ||
          (await Timetable.findOne({}).sort({ version: -1, createdAt: -1 }).lean());
    }

    // 5. Batch-fetch CalendarEvents, CalendarDayExceptions, ExamTimetables, and Lookup Entities (zero N+1!)
    const eventFilter: Record<string, any> = {
      confirmationStatus: 'CONFIRMED',
      $or: [
        { startDate: { $lte: queryEndDate }, endDate: { $gte: queryStartDate } },
        { 'recurrence.freq': { $ne: 'NONE' }, startDate: { $lte: queryEndDate } },
      ],
    };
    if (academicYearDoc) {
      eventFilter.academicYearId = academicYearDoc._id;
    }

    const exceptionFilter: Record<string, any> = {
      date: { $gte: parseDateKeyToUtcDate(rangeStart), $lte: queryEndDate },
    };
    if (timetableDoc) {
      exceptionFilter.timetableId = timetableDoc._id;
    }

    const examFilter: Record<string, any> = {
      status: 'PUBLISHED',
      startDate: { $lte: queryEndDate },
      endDate: { $gte: parseDateKeyToUtcDate(rangeStart) },
    };

    const substitutionFilter: Record<string, any> = {
      dateKey: { $gte: rangeStart, $lte: rangeEnd },
      status: { $in: ['UNASSIGNED', 'PROPOSED', 'ASSIGNED', 'COMPLETED'] },
    };

    queryCount += 4;
    const [events, exceptions, publishedExams, activeSubstitutions, educatorLeaves] = await Promise.all([
      CalendarEvent.find(eventFilter).lean(),
      timetableDoc ? CalendarDayException.find(exceptionFilter).lean() : Promise.resolve([]),
      ExamTimetable.find(examFilter).lean(),
      SubstitutionAssignment.find(substitutionFilter).lean(),
      params.educatorId && isValidObjectId(params.educatorId)
        ? LeaveRequest.find({
            educatorId: new Types.ObjectId(params.educatorId),
            status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] },
            fromDateKey: { $lte: rangeEnd },
            toDateKey: { $gte: rangeStart },
          })
            .select('leaveCode fromDateKey toDateKey status')
            .lean()
        : Promise.resolve([]),
    ]);

    const subsByDateAndSession = new Map<string, any>();
    const subsCountByDateForEd = new Map<string, number>();
    for (const sub of activeSubstitutions) {
      subsByDateAndSession.set(`${sub.dateKey}:${sub.sessionId?.toString()}`, sub);
      if (
        params.educatorId &&
        sub.substituteEducatorId?.toString() === params.educatorId &&
        ['ASSIGNED', 'COMPLETED'].includes(sub.status)
      ) {
        subsCountByDateForEd.set(sub.dateKey, (subsCountByDateForEd.get(sub.dateKey) || 0) + 1);
      }
    }

    const leaveMarkerByDate = new Map<string, { status: 'PENDING' | 'APPROVED'; code: string }>();
    for (const lr of educatorLeaves) {
      const mStatus: 'PENDING' | 'APPROVED' = lr.status === 'APPROVED' ? 'APPROVED' : 'PENDING';
      for (const dk of enumerateDateKeys(lr.fromDateKey, lr.toDateKey)) {
        if (dk < rangeStart || dk > rangeEnd) continue;
        const prev = leaveMarkerByDate.get(dk);
        if (!prev || mStatus === 'APPROVED') {
          leaveMarkerByDate.set(dk, { status: mStatus, code: lr.leaveCode });
        }
      }
    }

    // Lookup maps for readable session & exam metadata
    let courseMap = new Map<string, any>();
    let educatorMap = new Map<string, any>();
    let venueMap = new Map<string, any>();
    let cohortMap = new Map<string, any>();

    const baseSessions = Array.isArray(timetableDoc?.sessions) ? timetableDoc.sessions : [];
    const relevantBaseSessions = includeSessions
      ? baseSessions.filter((s: any) => {
          if (params.cohortId && s.cohortId?.toString() !== params.cohortId) return false;
          if (params.educatorId && s.educatorId?.toString() !== params.educatorId) return false;
          if (params.venueId && s.venueId?.toString() !== params.venueId) return false;
          return true;
        })
      : [];

    const needsMetadata =
      relevantBaseSessions.length > 0 ||
      publishedExams.length > 0 ||
      activeSubstitutions.length > 0 ||
      exceptions.length > 0;

    if (includeSessions && needsMetadata || publishedExams.length > 0) {
      const pre = params.preloaded;
      const preEducatorIds = new Set((pre?.educators || []).map((e) => e._id?.toString()));
      const neededExternalEducators =
        !pre?.educators
          ? true
          : activeSubstitutions.some(
              (s) =>
                (s.substituteEducatorId && !preEducatorIds.has(s.substituteEducatorId.toString())) ||
                (s.leaveEducatorId && !preEducatorIds.has(s.leaveEducatorId.toString()))
            ) ||
            publishedExams.some((ex) =>
              (ex.entries || []).some((entry: any) =>
                (entry.invigilatorIds || []).some((id: any) => !preEducatorIds.has(id?.toString()))
              )
            ) ||
            relevantBaseSessions.some(
              (s: any) => s.educatorId && !preEducatorIds.has(s.educatorId.toString())
            );

      const needCourses = !pre?.courses;
      const needVenues = !pre?.venues;
      const needCohorts = !pre?.cohorts;

      if (needCourses) queryCount++;
      if (neededExternalEducators) queryCount++;
      if (needVenues) queryCount++;
      if (needCohorts) queryCount++;

      const [courses, educators, venues, cohorts] = await Promise.all([
        needCourses ? Course.find({}, { code: 1, name: 1, departmentId: 1 }).lean() : Promise.resolve(pre!.courses!),
        neededExternalEducators
          ? Educator.find({}, { name: 1, employeeCode: 1, departmentId: 1 }).lean()
          : Promise.resolve(pre!.educators!),
        needVenues ? Venue.find({}, { code: 1, name: 1, capacity: 1 }).lean() : Promise.resolve(pre!.venues!),
        needCohorts
          ? Cohort.find({}, { code: 1, name: 1, departmentId: 1, headcount: 1 }).lean()
          : Promise.resolve(pre!.cohorts!),
      ]);
      courseMap = new Map(courses.map((c) => [c._id.toString(), c]));
      educatorMap = new Map(educators.map((e) => [e._id.toString(), e]));
      venueMap = new Map(venues.map((v) => [v._id.toString(), v]));
      cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));
    } else if (params.preloaded) {
      if (params.preloaded.courses) courseMap = new Map(params.preloaded.courses.map((c) => [c._id.toString(), c]));
      if (params.preloaded.educators) educatorMap = new Map(params.preloaded.educators.map((e) => [e._id.toString(), e]));
      if (params.preloaded.venues) venueMap = new Map(params.preloaded.venues.map((v) => [v._id.toString(), v]));
      if (params.preloaded.cohorts) cohortMap = new Map(params.preloaded.cohorts.map((c) => [c._id.toString(), c]));
    }

    // Pre-index exceptions by dateKey
    const exceptionsByDate = new Map<string, any[]>();
    for (const ex of exceptions) {
      const list = exceptionsByDate.get(ex.dateKey) || [];
      list.push(ex);
      exceptionsByDate.set(ex.dateKey, list);
    }

    // Pre-index published exam entries by dateKey
    const examsByDate = new Map<
      string,
      Array<{ examDoc: any; entry: any }>
    >();
    for (const exDoc of publishedExams) {
      for (const entry of exDoc.entries || []) {
        const list = examsByDate.get(entry.dateKey) || [];
        list.push({ examDoc: exDoc, entry });
        examsByDate.set(entry.dateKey, list);
      }
    }

    // Compute Day-Order rotation pointer if dayOrderMode is enabled
    const dayOrderMap = new Map<string, number>();
    if (workingWeekConfig.dayOrderMode) {
      const lookbackKeys =
        projectionStart === rangeStart ? dayKeys : enumerateDateKeys(projectionStart, rangeEnd);
      const count = Math.max(1, workingWeekConfig.dayOrderCount || 5);
      let currentOrder = activeTerm?.dayOrderStartIndex ?? 1;

      for (const dk of lookbackKeys) {
        const ww = evaluateWorkingWeekForDate(dk, workingWeekConfig, timeConfig.slotsPerDay);
        const dayEvents = events.filter((e) => doesEventApplyOnDate(e, dk));
        const hasCompensatory = dayEvents.some(
          (e) => e.type === 'COMPENSATORY_DAY' || e.type === 'WORKING_DAY_OVERRIDE'
        );
        const hasFullStop = dayEvents.some(
          (e) =>
            e.scope === 'INSTITUTE' &&
            e.affectsTeaching !== false &&
            ['HOLIDAY', 'VACATION', 'EXAM', 'INSTITUTE_EVENT'].includes(e.type)
        );
        const isWorking = (ww.active || hasCompensatory) && !hasFullStop;
        if (isWorking) {
          dayOrderMap.set(dk, currentOrder);
          currentOrder = (currentOrder % count) + 1;
        }
      }
    }

    // Project each requested date in range
    const projectedDays: EffectiveCalendarDay[] = [];

    for (const dateKey of dayKeys) {
      const isoWeekday = getIsoWeekday(dateKey);
      const matchingTerm = terms.find(
        (t) => dateKey >= t.startDateKey && dateKey <= t.endDateKey
      );
      const ww = evaluateWorkingWeekForDate(dateKey, workingWeekConfig, timeConfig.slotsPerDay);

      const dayEvents = events.filter((e) => doesEventApplyOnDate(e, dateKey));
      const dayExceptions = exceptionsByDate.get(dateKey) || [];
      const dayExamPairs = examsByDate.get(dateKey) || [];

      const compEvent = dayEvents.find(
        (e) => e.type === 'COMPENSATORY_DAY' || e.type === 'WORKING_DAY_OVERRIDE'
      );
      const instituteHoliday = dayEvents.find(
        (e) => e.scope === 'INSTITUTE' && e.affectsTeaching !== false && e.type === 'HOLIDAY'
      );
      const instituteVacation = dayEvents.find(
        (e) => e.scope === 'INSTITUTE' && e.affectsTeaching !== false && e.type === 'VACATION'
      );
      const instituteExamEvent = dayEvents.find(
        (e) => e.scope === 'INSTITUTE' && e.affectsTeaching !== false && e.type === 'EXAM'
      );
      const instituteOtherEvent = dayEvents.find(
        (e) => e.scope === 'INSTITUTE' && e.affectsTeaching !== false && e.type === 'INSTITUTE_EVENT'
      );
      const restrictedEvent = dayEvents.find((e) => e.type === 'RESTRICTED_HOLIDAY');

      const hasPublishedExamToday = dayExamPairs.some((p) => p.examDoc.suspendRegularClasses !== false);
      const hasCohortFilteredExam =
        Boolean(params.cohortId) &&
        dayExamPairs.some(
          (p) =>
            p.examDoc.suspendRegularClasses !== false &&
            (p.examDoc.scope === 'INSTITUTE' ||
              (p.entry.cohortIds || []).some((cid: any) => String(cid) === params.cohortId))
        );
      const cohortKeys = Array.from(cohortMap.keys());
      const allInstituteCohortsInExam =
        cohortKeys.length > 0 &&
        hasPublishedExamToday &&
        cohortKeys.every((cid) =>
          dayExamPairs.some(
            (p) =>
              p.examDoc.suspendRegularClasses !== false &&
              (p.examDoc.scope === 'INSTITUTE' ||
                (p.entry.cohortIds || []).some((id: any) => String(id) === cid))
          )
        );
      const isInstituteExam =
        Boolean(instituteExamEvent) ||
        hasCohortFilteredExam ||
        allInstituteCohortsInExam ||
        (hasPublishedExamToday && dayExamPairs.some((p) => p.examDoc.scope === 'INSTITUTE'));

      let classification: EffectiveDayClassification = 'WORKING_FULL';
      let badgeCode: EffectiveCalendarDay['badgeCode'] = 'W';
      let isWorkingDay = ww.active;
      let isHalfDay = ww.isHalfDay;
      let isCompensatory = false;
      let maxSlotCount = ww.maxSlotCount;

      if (instituteVacation) {
        classification = 'VACATION';
        badgeCode = 'V';
        isWorkingDay = false;
        isHalfDay = false;
        maxSlotCount = 0;
      } else if (instituteHoliday) {
        classification = 'HOLIDAY';
        badgeCode = 'H';
        isWorkingDay = false;
        isHalfDay = false;
        maxSlotCount = 0;
      } else if (isInstituteExam) {
        classification = 'EXAM';
        badgeCode = 'E';
        isWorkingDay = false;
        isHalfDay = false;
        maxSlotCount = 0;
      } else if (instituteOtherEvent) {
        classification = 'INSTITUTE_EVENT';
        badgeCode = 'I';
        isWorkingDay = false;
        isHalfDay = false;
        maxSlotCount = 0;
      } else if (compEvent) {
        classification = 'COMPENSATORY';
        badgeCode = 'C';
        isWorkingDay = true;
        isCompensatory = true;
        maxSlotCount = compEvent.overrideConfig?.maxSlotCount
          ? Math.min(timeConfig.slotsPerDay, compEvent.overrideConfig.maxSlotCount)
          : timeConfig.slotsPerDay;
        isHalfDay = maxSlotCount < timeConfig.slotsPerDay;
      } else if (!ww.active) {
        classification = ww.offReason === 'ALTERNATING_OFF' ? 'ALTERNATING_OFF' : 'WEEKLY_OFF';
        badgeCode = 'O';
        isWorkingDay = false;
        isHalfDay = false;
        maxSlotCount = 0;
      } else if (restrictedEvent) {
        classification = 'RESTRICTED_HOLIDAY';
        badgeCode = 'R';
        isWorkingDay = true;
      } else if (ww.isHalfDay) {
        classification = 'WORKING_HALF';
        badgeCode = '½';
        isWorkingDay = true;
      }

      const dayOrderIndex = dayOrderMap.get(dateKey);
      let effectiveTemplateDay: number | undefined;
      if (isWorkingDay) {
        if (compEvent?.overrideConfig?.followDayOfWeek) {
          effectiveTemplateDay = compEvent.overrideConfig.followDayOfWeek;
        } else if (workingWeekConfig.dayOrderMode && dayOrderIndex) {
          const orderedDays = [...workingWeekConfig.workingDays].sort((a, b) => a - b);
          effectiveTemplateDay = orderedDays[(dayOrderIndex - 1) % orderedDays.length] ?? isoWeekday;
        } else {
          effectiveTemplateDay = isoWeekday;
        }
      }

      const teachingWeight = !isWorkingDay
        ? 0
        : isHalfDay
        ? workingWeekConfig.halfDayTeachingWeight
        : 1.0;

      // Determine scoped blackouts & exam sessions
      const blackoutVenues = new Set<string>();
      const blackoutEducators = new Set<string>();
      const examSessions: ProjectedExamItem[] = [];

      for (const { examDoc, entry } of dayExamPairs) {
        const entryCohortIds = (entry.cohortIds || []).map((id: any) => String(id));
        const entryVenueIds = (entry.venueIds || []).map((id: any) => String(id));
        const entryInvigIds = (entry.invigilatorIds || []).map((id: any) => String(id));

        // Optional entity filter
        if (params.cohortId && !entryCohortIds.includes(params.cohortId)) continue;
        if (params.venueId && !entryVenueIds.includes(params.venueId)) continue;
        if (params.educatorId && !entryInvigIds.includes(params.educatorId)) continue;

        if (examDoc.blackoutVenues) {
          entryVenueIds.forEach((v: string) => blackoutVenues.add(v));
        }
        if (examDoc.blackoutEducators) {
          entryInvigIds.forEach((e: string) => blackoutEducators.add(e));
        }

        examSessions.push({
          examTimetableId: examDoc._id.toString(),
          examTimetableName: examDoc.name,
          examType: entry.examType || examDoc.examType,
          entryId: entry._id ? entry._id.toString() : `${examDoc._id}-${entry.courseCode}`,
          dateKey,
          startTime: entry.startTime,
          endTime: entry.endTime,
          shiftLabel: entry.shiftLabel,
          courseCode: entry.courseCode,
          courseName: entry.courseName,
          cohortIds: entryCohortIds,
          cohortCodes: entryCohortIds.map((cid: string) => cohortMap.get(cid)?.code || cid),
          venueIds: entryVenueIds,
          venueCodes: entryVenueIds.map((vid: string) => venueMap.get(vid)?.code || vid),
          invigilatorIds: entryInvigIds,
          invigilatorNames: entryInvigIds.map((eid: string) => educatorMap.get(eid)?.name || eid),
          notes: entry.notes,
        });
      }

      // Compute running, cancelled, and compensatory sessions
      const sessions: ProjectedSessionItem[] = [];
      const cancelledSessions: ProjectedSessionItem[] = [];
      const compensatorySessions: ProjectedSessionItem[] = [];

      if (includeSessions) {
        // Scoped teaching-suspending events (department/cohort level)
        const scopedBlocks = dayEvents.filter(
          (e) => e.scope !== 'INSTITUTE' && e.affectsTeaching !== false
        );
        const scopedExamCohorts = new Set<string>();
        for (const { examDoc, entry } of dayExamPairs) {
          if (examDoc.suspendRegularClasses !== false) {
            for (const cid of entry.cohortIds || []) {
              scopedExamCohorts.add(String(cid));
            }
          }
        }

        const cancelledByHolidayOrExam =
          !isWorkingDay &&
          ww.active &&
          ['HOLIDAY', 'VACATION', 'EXAM', 'INSTITUTE_EVENT'].includes(classification);

        const templateDayToProject =
          effectiveTemplateDay ??
          (isWorkingDay || cancelledByHolidayOrExam ? isoWeekday : undefined);
        const candidateBaseSessions =
          templateDayToProject !== undefined
            ? baseSessions.filter((s: any) => (s.day ?? s.dayOfWeek) === templateDayToProject)
            : [];

        const exceptionByBaseId = new Map<string, any>();
        for (const ex of dayExceptions) {
          if (ex.baseSessionId) {
            exceptionByBaseId.set(ex.baseSessionId.toString(), ex);
          }
        }

        for (const s of candidateBaseSessions) {
          const cohortId = s.cohortId?.toString() || '';
          const educatorId = s.educatorId?.toString() || '';
          const venueId = s.venueId?.toString() || '';
          const courseId = s.courseId?.toString() || '';
          const cohortDoc = cohortMap.get(cohortId);
          const courseDoc = courseMap.get(courseId);
          const educatorDoc = educatorMap.get(educatorId);
          const venueDoc = venueMap.get(venueId);
          const deptId = cohortDoc?.departmentId?.toString() || courseDoc?.departmentId?.toString() || '';

          if (params.cohortId && cohortId !== params.cohortId) continue;

          const baseSessionId = s._id?.toString() || '';
          const ex = exceptionByBaseId.get(baseSessionId);
          const sub = subsByDateAndSession.get(`${dateKey}:${baseSessionId}`);

          if (params.educatorId) {
            const subEducatorId = sub?.substituteEducatorId?.toString();
            const exEducatorId = ex?.action === 'SUBSTITUTED' ? ex.educatorId?.toString() : undefined;
            const matchesOriginal = educatorId === params.educatorId;
            const matchesSubstitute =
              (subEducatorId && subEducatorId === params.educatorId && ['ASSIGNED', 'COMPLETED'].includes(sub.status)) ||
              (exEducatorId && exEducatorId === params.educatorId);
            if (!matchesOriginal && !matchesSubstitute) continue;
          }

          if (params.venueId && venueId !== params.venueId) continue;
          if (params.departmentId && deptId !== params.departmentId) continue;

          const startSlot = s.slot ?? s.startSlotIndex ?? 0;
          const duration = s.duration ?? s.durationSlots ?? 1;

          const mappedBase: ProjectedSessionItem = {
            id: `${dateKey}:${baseSessionId}`,
            baseSessionId,
            courseOfferingId: s.courseOfferingId?.toString(),
            courseId,
            courseCode: courseDoc?.code || 'COURSE',
            courseName: courseDoc?.name || 'Course',
            cohortId,
            cohortCode: cohortDoc?.code || 'COHORT',
            cohortName: cohortDoc?.name || 'Cohort',
            educatorId,
            educatorName: educatorDoc?.name || 'Faculty',
            educatorCode: educatorDoc?.employeeCode || 'FAC',
            venueId,
            venueCode: venueDoc?.code || 'RM',
            venueName: venueDoc?.name || venueDoc?.code || 'Room',
            studentGroupId: s.studentGroupId?.toString(),
            day: isoWeekday,
            slot: startSlot,
            duration,
            sessionType: s.sessionType || 'LECTURE',
            status: isCompensatory ? 'COMPENSATORY_ADD' : 'RUNNING',
            isCompensatory,
          };

          // Check full-day holiday, vacation, exam, or institute event cancellation
          if (cancelledByHolidayOrExam) {
            if (startSlot + duration <= ww.maxSlotCount) {
              const reasonEvent =
                instituteHoliday || instituteVacation || instituteExamEvent || instituteOtherEvent;
              cancelledSessions.push({
                ...mappedBase,
                status: 'CANCELLED',
                cancellationReason: reasonEvent
                  ? `${reasonEvent.type}: ${reasonEvent.title}`
                  : `Suspended (${classification.toLowerCase()})`,
              });
            }
            continue;
          }

          // Check Half-Day truncation
          if (isWorkingDay && startSlot + duration > maxSlotCount) {
            cancelledSessions.push({
              ...mappedBase,
              status: 'CANCELLED',
              cancellationReason: `Outside half-day slot limit (${maxSlotCount} periods)`,
            });
            continue;
          }

          // Check scoped holiday/event/exam suspension
          const blockingEvent = scopedBlocks.find((ev) => {
            const ids = (ev.scopeIds || []).map((id: any) => id.toString());
            if (ev.scope === 'COHORT') return ids.includes(cohortId);
            if (ev.scope === 'DEPARTMENT') return deptId && ids.includes(deptId);
            if (ev.scope === 'ACADEMIC_YEAR') return true;
            return false;
          });

          if (blockingEvent) {
            cancelledSessions.push({
              ...mappedBase,
              status: 'CANCELLED',
              cancellationReason: `${blockingEvent.type}: ${blockingEvent.title}`,
            });
            continue;
          }

          if (scopedExamCohorts.has(cohortId)) {
            cancelledSessions.push({
              ...mappedBase,
              status: 'CANCELLED',
              cancellationReason: 'Suspended for scheduled examination',
            });
            continue;
          }

          if (blackoutVenues.has(venueId) || blackoutEducators.has(educatorId)) {
            cancelledSessions.push({
              ...mappedBase,
              status: 'CANCELLED',
              cancellationReason: blackoutVenues.has(venueId)
                ? 'Venue reserved for exam duty'
                : 'Educator assigned to exam invigilation',
            });
            continue;
          }

          // Overlay approved leave / SubstitutionAssignment cleanly ahead of generic CalendarDayException
          if (sub) {
            const assignedSubId = sub.substituteEducatorId?.toString();
            const assignedSubDoc = assignedSubId ? educatorMap.get(assignedSubId) : undefined;
            const isAssigned = Boolean(assignedSubId && ['ASSIGNED', 'COMPLETED'].includes(sub.status));

            if (params.educatorId && params.educatorId === educatorId) {
              cancelledSessions.push({
                ...mappedBase,
                status: 'CANCELLED',
                coverageStatus: isAssigned ? 'COVERED_BY_SUBSTITUTE' : 'ON_LEAVE_UNCOVERED',
                substituteEducatorId: isAssigned ? assignedSubId : undefined,
                substituteEducatorName: isAssigned ? assignedSubDoc?.name : undefined,
                leaveRequestId: sub.leaveRequestId?.toString(),
                substitutionAssignmentId: sub._id?.toString(),
                cancellationReason: isAssigned
                  ? `On approved leave (covered by ${assignedSubDoc?.name || 'Substitute'})`
                  : 'On approved leave (awaiting substitute assignment)',
              });
              continue;
            }

            if (isAssigned) {
              sessions.push({
                ...mappedBase,
                educatorId: assignedSubId!,
                educatorName: assignedSubDoc?.name || 'Substitute Faculty',
                educatorCode: assignedSubDoc?.employeeCode || 'SUB',
                status: 'SUBSTITUTED',
                coverageStatus:
                  params.educatorId && params.educatorId === assignedSubId
                    ? 'SUBSTITUTING'
                    : 'COVERED_BY_SUBSTITUTE',
                coveringForEducatorId: educatorId,
                coveringForEducatorName: mappedBase.educatorName,
                leaveRequestId: sub.leaveRequestId?.toString(),
                substitutionAssignmentId: sub._id?.toString(),
              });
              continue;
            }
          }

          // Check explicit date exception
          if (ex) {
            if (ex.action === 'CANCELLED') {
              cancelledSessions.push({
                ...mappedBase,
                status: 'CANCELLED',
                coverageStatus: 'CANCELLED',
                cancellationReason: ex.reason,
              });
              continue;
            }
            if (
              ex.action === 'SUBSTITUTED' &&
              params.educatorId &&
              params.educatorId === educatorId &&
              ex.educatorId?.toString() !== educatorId
            ) {
              const nextEd = ex.educatorId ? educatorMap.get(ex.educatorId.toString()) : educatorDoc;
              cancelledSessions.push({
                ...mappedBase,
                status: 'CANCELLED',
                coverageStatus: 'COVERED_BY_SUBSTITUTE',
                substituteEducatorId: ex.educatorId?.toString(),
                substituteEducatorName: nextEd?.name,
                cancellationReason: ex.reason || `Covered by ${nextEd?.name || 'Substitute'}`,
              });
              continue;
            }
            const nextEd = ex.educatorId ? educatorMap.get(ex.educatorId.toString()) : educatorDoc;
            const nextVenue = ex.venueId ? venueMap.get(ex.venueId.toString()) : venueDoc;
            sessions.push({
              ...mappedBase,
              educatorId: ex.educatorId ? ex.educatorId.toString() : educatorId,
              educatorName: nextEd?.name || mappedBase.educatorName,
              educatorCode: nextEd?.employeeCode || mappedBase.educatorCode,
              venueId: ex.venueId ? ex.venueId.toString() : venueId,
              venueCode: nextVenue?.code || mappedBase.venueCode,
              venueName: nextVenue?.name || mappedBase.venueName,
              slot: ex.startSlotIndex ?? mappedBase.slot,
              duration: ex.durationSlots ?? mappedBase.duration,
              status: ex.action === 'SUBSTITUTED' ? 'SUBSTITUTED' : 'RESCHEDULED',
              coverageStatus:
                ex.action === 'SUBSTITUTED' && params.educatorId === ex.educatorId?.toString()
                  ? 'SUBSTITUTING'
                  : 'NORMAL',
              ...(ex.action === 'SUBSTITUTED'
                ? {
                    coveringForEducatorId: educatorId,
                    coveringForEducatorName: mappedBase.educatorName,
                  }
                : {}),
            });
            continue;
          }

          if (isCompensatory) {
            compensatorySessions.push(mappedBase);
          }
          sessions.push(mappedBase);
        }

        // Add standalone COMPENSATORY_ADD exceptions (not linked to baseSessionId)
        for (const ex of dayExceptions) {
          if (ex.action === 'COMPENSATORY_ADD' && !ex.baseSessionId) {
            const cohortId = ex.cohortId?.toString() || '';
            const educatorId = ex.educatorId?.toString() || '';
            const venueId = ex.venueId?.toString() || '';
            const courseId = ex.courseId?.toString() || '';
            if (params.cohortId && cohortId !== params.cohortId) continue;
            if (params.educatorId && educatorId !== params.educatorId) continue;
            if (params.venueId && venueId !== params.venueId) continue;

            const cohortDoc = cohortMap.get(cohortId);
            const courseDoc = courseMap.get(courseId);
            const educatorDoc = educatorMap.get(educatorId);
            const venueDoc = venueMap.get(venueId);

            const extraItem: ProjectedSessionItem = {
              id: `${dateKey}:ex:${ex._id.toString()}`,
              courseOfferingId: ex.courseOfferingId?.toString(),
              courseId,
              courseCode: courseDoc?.code || 'MAKEUP',
              courseName: courseDoc?.name || ex.reason || 'Compensatory Session',
              cohortId,
              cohortCode: cohortDoc?.code || 'COHORT',
              cohortName: cohortDoc?.name || 'Cohort',
              educatorId,
              educatorName: educatorDoc?.name || 'Faculty',
              educatorCode: educatorDoc?.employeeCode || 'FAC',
              venueId,
              venueCode: venueDoc?.code || 'RM',
              venueName: venueDoc?.name || 'Room',
              day: isoWeekday,
              slot: ex.startSlotIndex ?? 0,
              duration: ex.durationSlots ?? 1,
              sessionType: ex.sessionType || 'LECTURE',
              status: 'COMPENSATORY_ADD',
              isCompensatory: true,
            };
            compensatorySessions.push(extraItem);
            sessions.push(extraItem);
          }
        }
      }

      projectedDays.push({
        dateKey,
        isoWeekday,
        termId: matchingTerm?._id?.toString(),
        termName: matchingTerm?.name,
        classification,
        badgeCode,
        isWorkingDay,
        isHalfDay,
        isCompensatory,
        teachingWeight,
        maxSlotCount,
        effectiveTemplateDay,
        dayOrderIndex,
        events: dayEvents.map((e) => ({
          id: e._id.toString(),
          title: e.title,
          type: e.type,
          scope: e.scope,
          scopeIds: (e.scopeIds || []).map((id: any) => id.toString()),
          affectsTeaching: e.affectsTeaching !== false,
          isLunarTentative: Boolean(e.isLunarTentative),
          source: e.source,
          overrideConfig: e.overrideConfig,
        })),
        sessions: sessions.sort((a, b) => a.slot - b.slot),
        cancelledSessions,
        compensatorySessions,
        examSessions,
        blackoutVenueIds: Array.from(blackoutVenues),
        blackoutEducatorIds: Array.from(blackoutEducators),
        ...(leaveMarkerByDate.has(dateKey)
          ? {
              myLeaveStatus: leaveMarkerByDate.get(dateKey)!.status,
              myLeaveCode: leaveMarkerByDate.get(dateKey)!.code,
            }
          : {}),
        ...(params.educatorId ? { substitutingCount: subsCountByDateForEd.get(dateKey) || 0 } : {}),
      });
    }

    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    recordCalendarQueryMetric(durationMs, false);

    const result: CalendarRangeProjection = {
      from: rangeStart,
      to: rangeEnd,
      academicYear: academicYearDoc
        ? {
            id: academicYearDoc._id.toString(),
            name: academicYearDoc.name,
            startDateKey: academicYearDoc.startDateKey,
            endDateKey: academicYearDoc.endDateKey,
            minTeachingDays: academicYearDoc.minTeachingDays,
          }
        : undefined,
      term: activeTerm
        ? {
            id: activeTerm._id.toString(),
            name: activeTerm.name,
            code: activeTerm.code,
            startDateKey: activeTerm.startDateKey,
            endDateKey: activeTerm.endDateKey,
            minTeachingDays: activeTerm.minTeachingDays,
            minTeachingWeeks: activeTerm.minTeachingWeeks,
          }
        : undefined,
      workingWeekConfig,
      timeConfig,
      days: projectedDays,
      meta: {
        cacheHit: false,
        queryCount,
        durationMs,
        totalDays: projectedDays.length,
      },
    };

    await setCachedCalendarValue(cacheKey, result, 300, params.redisUrl);
    return result;
  });
}

export function isValidObjectId(id?: string): boolean {
  return Boolean(id && Types.ObjectId.isValid(id));
}
