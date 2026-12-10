import { Types } from 'mongoose';
import {
  SolveRequestPayloadSchema,
  cloneDefaultTimeConfig,
  type SolveRequestPayload,
  type TimeConfig,
} from '@chronosai/shared-types';
import {
  Institution,
  Cohort,
  StudentGroup,
  Educator,
  Venue,
  Course,
  CourseOffering,
  ElectiveBasket,
  DynamicHODRule,
  TimetableSlot,
} from '../models/index.js';

import { TenantContext } from '../tenancy/tenantContext.js';

export interface BuildSolveRequestOptions {
  timetableId?: string;
  academicYear?: string;
  term?: string;
  timeLimitSeconds?: number;
  searchWorkers?: number;
  randomSeed?: number;
  relativeGapLimit?: number;
  incrementalMode?: boolean;
  stabilityWeight?: number;
  parentTimetableId?: string;
  fixedOfferingIds?: string[];
  softConstraintWeights?: {
    minimizeEducatorGaps?: number;
    balanceDailyLoad?: number;
    honorEducatorPreferences?: number;
  };
}

/**
 * SolveRequestBuilder
 * Assembles tenant's active configuration, cohorts, student groups, educators,
 * venues, offerings, elective baskets, and active HOD rules into a validated SolveRequestPayload.
 */
export async function buildSolveRequest(
  institutionId: string,
  options: BuildSolveRequestOptions = {}
): Promise<SolveRequestPayload> {
  return TenantContext.run(institutionId, async () => {
    const institution = await Institution.findById(institutionId, null, { skipTenantScoping: true });
    if (!institution) {
      throw new Error(`Institution '${institutionId}' not found`);
    }

  const timeConfig: TimeConfig = institution.timeConfig || cloneDefaultTimeConfig();
  const halfDayBlackouts: Array<{ day: number; slot: number }> = [];
  const halfDays = Array.isArray((institution as any).workingWeekConfig?.halfDays)
    ? (institution as any).workingWeekConfig.halfDays
    : [];
  for (const hd of halfDays) {
    if (
      typeof hd?.day === 'number' &&
      typeof hd?.maxSlotCount === 'number' &&
      hd.maxSlotCount < timeConfig.slotsPerDay &&
      timeConfig.days.includes(hd.day)
    ) {
      for (let s = Math.max(0, hd.maxSlotCount); s < timeConfig.slotsPerDay; s++) {
        halfDayBlackouts.push({ day: hd.day, slot: s });
      }
    }
  }

  const academicYear = options.academicYear || institution.academicYear || '2026-2027';
  const term = options.term || institution.term || 'ODD';
  const timetableId = options.timetableId || new Types.ObjectId().toString();

  // Concurrently fetch all tenant academic entities
  const [
    cohortsDocs,
    studentGroupsDocs,
    educatorsDocs,
    venuesDocs,
    coursesDocs,
    offeringsDocs,
    electiveBasketsDocs,
    hodRulesDocs,
  ] = await Promise.all([
    Cohort.find({ institutionId }),
    StudentGroup.find({ institutionId }),
    Educator.find({ institutionId }),
    Venue.find({ institutionId }),
    Course.find({ institutionId }),
    CourseOffering.find({ institutionId }),
    ElectiveBasket.find({ institutionId }),
    DynamicHODRule.find({ institutionId, active: true }),
  ]);

  const cohorts = cohortsDocs.map((c) => ({
    id: c._id.toString(),
    code: c.code,
    headcount: c.headcount,
    baseVenueId: c.baseVenueId ? c.baseVenueId.toString() : undefined,
  }));

  const studentGroups = studentGroupsDocs.map((g) => ({
    id: g._id.toString(),
    cohortId: g.cohortId.toString(),
    code: g.code,
    headcount: g.headcount,
  }));

  const mergeSlotsWithHalfDays = (
    base: Array<{ day: number; slot: number }>
  ): Array<{ day: number; slot: number }> => {
    if (halfDayBlackouts.length === 0) return base;
    const seen = new Set(base.map((s) => `${s.day}:${s.slot}`));
    const merged = [...base];
    for (const hb of halfDayBlackouts) {
      const k = `${hb.day}:${hb.slot}`;
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(hb);
      }
    }
    return merged;
  };

  const educators = educatorsDocs.map((e) => ({
    id: e._id.toString(),
    employeeCode: e.employeeCode,
    name: e.name,
    maxHoursPerDay: e.maxHoursPerDay,
    maxHoursPerWeek: e.maxHoursPerWeek,
    unavailableSlots: mergeSlotsWithHalfDays(
      (e.unavailableSlots || []).map((s) => ({ day: s.day, slot: s.slot }))
    ),
    preferredSlots: (e.preferredSlots || []).map((s) => ({ day: s.day, slot: s.slot })),
  }));

  const venues = venuesDocs.map((v) => ({
    id: v._id.toString(),
    code: v.code,
    capacity: v.capacity,
    venueTypeId: v.venueTypeId.toString(),
    isSpare: Boolean(v.isSpare),
    unavailableSlots: mergeSlotsWithHalfDays(
      (v.unavailableSlots || []).map((s) => ({ day: s.day, slot: s.slot }))
    ),
  }));

  const courses = coursesDocs.map((c) => ({
    id: c._id.toString(),
    code: c.code,
    name: c.name,
    type: c.type,
    requiredVenueTypeId: c.requiredVenueTypeId ? c.requiredVenueTypeId.toString() : undefined,
  }));

  const courseMap = new Map(coursesDocs.map((c) => [c._id.toString(), c]));

  const offerings = offeringsDocs.map((o) => {
    const course = courseMap.get(o.courseId.toString());
    return {
      id: o._id.toString(),
      courseId: o.courseId.toString(),
      courseCode: course?.code,
      courseName: course?.name,
      cohortId: o.cohortId.toString(),
      educatorId: o.educatorId.toString(),
      studentGroupId: o.studentGroupId ? o.studentGroupId.toString() : undefined,
      electiveBasketId: o.electiveBasketId ? o.electiveBasketId.toString() : undefined,
      sessionsPerWeek: o.sessionsPerWeek,
      sessionDurationSlots: o.sessionDurationSlots,
      requiredVenueTypeId: o.requiredVenueTypeId.toString(),
      pinnedVenueId: o.pinnedVenueId ? o.pinnedVenueId.toString() : undefined,
    };
  });

  const electiveBaskets = electiveBasketsDocs.map((b) => ({
    id: b._id.toString(),
    code: b.code,
    courseIds: (b.courseIds || []).map((cid) => cid.toString()),
    cohortIds: (b.cohortIds || []).map((cid) => cid.toString()),
  }));

  const hodRules = hodRulesDocs.map((r) => ({
    id: r._id.toString(),
    ruleType: r.ruleType,
    courseOfferingId: r.courseOfferingId ? r.courseOfferingId.toString() : undefined,
    educatorId: r.educatorId ? r.educatorId.toString() : undefined,
    targetDay: r.targetDay,
    targetSlot: r.targetSlot,
    targetDuration: r.targetDuration,
    quotaCount: r.quotaCount,
    isHard: r.isHard ?? true,
    weight: r.weight ?? 100,
  }));

  // Optional warm-start and incremental fixed sessions from a parent timetable
  let warmStartSessions: SolveRequestPayload['warmStartSessions'];
  let fixedSessions: SolveRequestPayload['fixedSessions'];
  if (options.parentTimetableId && Types.ObjectId.isValid(options.parentTimetableId)) {
    const activeOfferingIds = new Set(offerings.map((o) => o.id));
    const activeVenueIds = new Set(venues.map((v) => v.id));
    const activeDays = new Set<number>(timeConfig.days || [1, 2, 3, 4, 5]);
    const maxSlots = Number(timeConfig.slotsPerDay) || 7;

    const parentSlots = await TimetableSlot.find({
      timetableId: new Types.ObjectId(options.parentTimetableId),
      status: { $ne: 'CANCELLED' },
    })
      .select({
        sessionId: 1,
        courseOfferingId: 1,
        venueId: 1,
        day: 1,
        sessionStartSlot: 1,
        sessionDuration: 1,
        dayOfWeek: 1,
        startSlotIndex: 1,
        durationSlots: 1,
      })
      .lean();

    const seenSessions = new Set<string>();
    const mappedHints = parentSlots
      .map((s: any) => ({
        _sessionKey: s.sessionId ? String(s.sessionId) : '',
        courseOfferingId: s.courseOfferingId ? String(s.courseOfferingId) : '',
        venueId: s.venueId ? String(s.venueId) : undefined,
        dayOfWeek: Number(s.day ?? s.dayOfWeek),
        startSlotIndex: Number(s.sessionStartSlot ?? s.startSlotIndex),
        durationSlots: Number(s.sessionDuration ?? s.durationSlots ?? 1),
      }))
      .filter((h) => {
        if (
          !h.courseOfferingId ||
          !activeOfferingIds.has(h.courseOfferingId) ||
          (h.venueId && !activeVenueIds.has(h.venueId)) ||
          !activeDays.has(h.dayOfWeek) ||
          !Number.isInteger(h.startSlotIndex) ||
          h.startSlotIndex < 0 ||
          h.startSlotIndex + (h.durationSlots || 1) > maxSlots
        ) {
          return false;
        }
        const dedupKey = h._sessionKey || `${h.courseOfferingId}:${h.dayOfWeek}:${h.startSlotIndex}`;
        if (seenSessions.has(dedupKey)) return false;
        seenSessions.add(dedupKey);
        return true;
      })
      .map(({ _sessionKey, ...hint }) => hint);

    if (mappedHints.length > 0) {
      warmStartSessions = mappedHints;
      if (options.incrementalMode && options.fixedOfferingIds && options.fixedOfferingIds.length > 0) {
        const fixSet = new Set(options.fixedOfferingIds);
        fixedSessions = mappedHints.filter((h) => fixSet.has(h.courseOfferingId));
      }
    }
  }

  const payload: SolveRequestPayload = {
    institutionId,
    timetableId,
    academicYear,
    term,
    timeConfig,
    cohorts,
    studentGroups,
    educators,
    venues,
    courses,
    offerings,
    electiveBaskets,
    hodRules,
    softConstraintWeights: options.softConstraintWeights,
    softWeights: options.softConstraintWeights
      ? {
          minimizeEducatorGaps: options.softConstraintWeights.minimizeEducatorGaps,
          balanceDailyLoad: options.softConstraintWeights.balanceDailyLoad,
          honorPreferences: options.softConstraintWeights.honorEducatorPreferences,
        }
      : undefined,
    solveOptions: {
      timeLimitSeconds: options.timeLimitSeconds ?? 30,
      searchWorkers: options.searchWorkers ?? 4,
      randomSeed: options.randomSeed ?? 42,
      ...(options.relativeGapLimit !== undefined ? { relativeGapLimit: options.relativeGapLimit } : {}),
      ...(options.incrementalMode !== undefined ? { incrementalMode: options.incrementalMode } : {}),
      ...(options.stabilityWeight !== undefined ? { stabilityWeight: options.stabilityWeight } : {}),
    },
    ...(warmStartSessions ? { warmStartSessions } : {}),
    ...(fixedSessions && fixedSessions.length > 0 ? { fixedSessions } : {}),
  };

    // Validate output strictly against schema
    return SolveRequestPayloadSchema.parse(payload);
  });
}
