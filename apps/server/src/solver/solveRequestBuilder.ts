import { Types } from 'mongoose';
import {
  SolveRequestPayloadSchema,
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
} from '../models/index.js';

import { TenantContext } from '../tenancy/tenantContext.js';

export interface BuildSolveRequestOptions {
  timetableId?: string;
  academicYear?: string;
  term?: string;
  timeLimitSeconds?: number;
  searchWorkers?: number;
  randomSeed?: number;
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

  const timeConfig: TimeConfig = institution.timeConfig || {
    days: [1, 2, 3, 4, 5],
    dayStart: '09:00',
    slotMinutes: 60,
    slotsPerDay: 7,
    breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
  };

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

  const educators = educatorsDocs.map((e) => ({
    id: e._id.toString(),
    employeeCode: e.employeeCode,
    name: e.name,
    maxHoursPerDay: e.maxHoursPerDay,
    maxHoursPerWeek: e.maxHoursPerWeek,
    unavailableSlots: (e.unavailableSlots || []).map((s) => ({ day: s.day, slot: s.slot })),
    preferredSlots: (e.preferredSlots || []).map((s) => ({ day: s.day, slot: s.slot })),
  }));

  const venues = venuesDocs.map((v) => ({
    id: v._id.toString(),
    code: v.code,
    capacity: v.capacity,
    venueTypeId: v.venueTypeId.toString(),
    isSpare: Boolean(v.isSpare),
    unavailableSlots: (v.unavailableSlots || []).map((s) => ({ day: s.day, slot: s.slot })),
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
    },
  };

    // Validate output strictly against schema
    return SolveRequestPayloadSchema.parse(payload);
  });
}
