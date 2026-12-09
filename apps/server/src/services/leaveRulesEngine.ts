import { Types } from 'mongoose';
import {
  addDaysToDateKey,
  cloneDefaultTimeConfig,
  daysBetweenDateKeys,
  enumerateDateKeys,
  getTodayDateKeyInTimeZone,
  resolveHalfDaySplitSlot,
  type InstitutionLeaveSettings,
  type LeaveApproverRole,
  type LeavePreviewRequest,
} from '@chronosai/shared-types';
import {
  Educator,
  Institution,
  LeaveRequest,
  Timetable,
  User,
  type ILeaveDayBreakdownEntry,
  type ILeavePolicyConfigDocument,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { resolveDateRange, type ProjectedSessionItem } from './calendarProjectionService.js';
import {
  computeAvailableDays,
  ensureDefaultLeavePolicies,
  ensureEducatorLeaveBalances,
  getInstitutionLeaveSettings,
} from './leavePolicyService.js';

export interface ImpactedSessionSummary {
  dateKey: string;
  sessionId: string;
  timetableId: string;
  day: number;
  slot: number;
  duration: number;
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  courseId: string;
  courseCode: string;
  courseName: string;
  cohortId: string;
  cohortCode: string;
  venueId: string;
  venueCode: string;
}

export interface LeavePreviewResult {
  valid: boolean;
  validationErrors: string[];
  academicYearId: string;
  termId?: string;
  policy: {
    id: string;
    code: string;
    name: string;
    category: string;
    sandwichMode: string;
    requiresDocument: boolean;
    requireDocumentAfterDays?: number;
    isPaid: boolean;
    isUncapped: boolean;
  };
  countedDays: number;
  availableBefore: number;
  availableAfter: number;
  requiresDocument: boolean;
  dayBreakdown: ILeaveDayBreakdownEntry[];
  impactedSessions: ImpactedSessionSummary[];
  approvalChainPreview: LeaveApproverRole[];
  fallbackApproverUserId?: string;
  peerValidation?: {
    eligible: boolean;
    educatorId: string;
    educatorName: string;
    conflictReason?: string;
  };
}

export function doesLeaveSlotOverlapSession(params: {
  durationMode: 'FULL_DAY' | 'HALF_DAY' | 'PERIOD_WISE';
  halfDaySession?: 'FIRST_HALF' | 'SECOND_HALF';
  splitSlot: number;
  periodSelections?: Array<{ dateKey: string; periods: number[] }>;
  dateKey: string;
  sessionSlot: number;
  sessionDuration: number;
}): boolean {
  const sStart = params.sessionSlot;
  const sEnd = params.sessionSlot + Math.max(1, params.sessionDuration) - 1;

  if (params.durationMode === 'FULL_DAY') {
    return true;
  }

  if (params.durationMode === 'HALF_DAY') {
    if (params.halfDaySession === 'FIRST_HALF') {
      // Any session overlapping [0 .. splitSlot - 1]
      return sStart < params.splitSlot;
    }
    if (params.halfDaySession === 'SECOND_HALF') {
      // Any session overlapping [splitSlot .. N]
      return sEnd >= params.splitSlot;
    }
    return false;
  }

  if (params.durationMode === 'PERIOD_WISE') {
    const sel = (params.periodSelections || []).find((p) => p.dateKey === params.dateKey);
    if (!sel || sel.periods.length === 0) return false;
    const periodSet = new Set(sel.periods);
    for (let slot = sStart; slot <= sEnd; slot++) {
      if (periodSet.has(slot)) return true;
    }
    return false;
  }

  return false;
}

export function isWorkingDayClassification(classification: string): boolean {
  return ['WORKING_FULL', 'WORKING_HALF', 'COMPENSATORY', 'EXAM'].includes(classification);
}

export function isNonWorkingBridgeClassification(classification: string): boolean {
  return ['HOLIDAY', 'RESTRICTED_HOLIDAY', 'WEEKLY_OFF', 'ALTERNATING_OFF', 'VACATION'].includes(
    classification
  );
}

export async function resolveApprovalChain(params: {
  institutionId: string;
  applicantUserId: string;
  applicantRole: string;
  applicantDepartmentId?: string;
  policy: ILeavePolicyConfigDocument | any;
  settings: InstitutionLeaveSettings;
  countedDays: number;
}): Promise<{ chain: LeaveApproverRole[]; fallbackApproverUserId?: string }> {
  const threshold =
    typeof params.policy.multiTierThresholdDaysOverride === 'number'
      ? params.policy.multiTierThresholdDaysOverride
      : params.settings.multiTierThresholdDays ?? 5;

  let chain: LeaveApproverRole[] = Array.isArray(params.policy.approvalChain) && params.policy.approvalChain.length > 0
    ? [...params.policy.approvalChain]
    : ['HOD'];

  // HOD self-leave ALWAYS escalates upward to ADMIN (never self-approved!)
  if (params.applicantRole === 'HOD' || !params.applicantDepartmentId) {
    chain = ['ADMIN'];
  } else if (params.applicantRole === 'ADMIN') {
    chain = ['ADMIN'];
  } else if (params.countedDays > threshold && !chain.includes('ADMIN')) {
    chain.push('ADMIN');
  }

  // Fallback approver resolution when applicant IS an ADMIN or when configured institutionally
  let fallbackApproverUserId = params.settings.fallbackApproverUserId;

  if (params.applicantRole === 'ADMIN') {
    // Prefer an explicitly configured fallback (if not applicant), else another active ADMIN
    const fallbackValid =
      fallbackApproverUserId && fallbackApproverUserId !== params.applicantUserId;
    if (!fallbackValid) {
      const otherAdmin = await User.findOne({
        institutionId: new Types.ObjectId(params.institutionId),
        role: 'ADMIN',
        status: 'ACTIVE',
        _id: { $ne: new Types.ObjectId(params.applicantUserId) },
      })
        .select('_id')
        .lean();
      if (otherAdmin) {
        fallbackApproverUserId = otherAdmin._id.toString();
      } else {
        // Last resort among distinct HOD/COORDINATOR so nobody approves their own request
        const otherSupervisor = await User.findOne({
          institutionId: new Types.ObjectId(params.institutionId),
          role: { $in: ['HOD', 'COORDINATOR'] },
          status: 'ACTIVE',
          _id: { $ne: new Types.ObjectId(params.applicantUserId) },
        })
          .select('_id')
          .lean();
        fallbackApproverUserId = otherSupervisor?._id?.toString();
      }
    }
  } else if (chain[0] === 'HOD' && params.applicantDepartmentId) {
    // Check whether an active HOD exists in the department; if none, route upward to ADMIN
    const deptHod = await User.findOne({
      institutionId: new Types.ObjectId(params.institutionId),
      role: 'HOD',
      status: 'ACTIVE',
      departmentId: new Types.ObjectId(params.applicantDepartmentId),
      _id: { $ne: new Types.ObjectId(params.applicantUserId) },
    })
      .select('_id')
      .lean();
    if (!deptHod) {
      chain = ['ADMIN'];
    }
  }

  return { chain, fallbackApproverUserId };
}

export interface EvaluateSpanBreakdownParams {
  fromDateKey: string;
  toDateKey: string;
  durationMode: 'FULL_DAY' | 'HALF_DAY' | 'PERIOD_WISE';
  halfDaySession?: 'FIRST_HALF' | 'SECOND_HALF';
  periodSelections?: Array<{ dateKey: string; periods: number[] }>;
  policy: {
    sandwichMode: string;
    includeHalfWorkingDayAs?: string;
    requiresMatchingRestrictedHoliday?: boolean;
  };
  timeConfig: { slotsPerDay: number };
  splitSlot: number;
  dayByKey: Map<string, any>;
  existingCoveredDates: Map<string, any[]>;
  timetableId: string;
}

export function evaluateLeaveSpanBreakdown(params: EvaluateSpanBreakdownParams): {
  dayBreakdown: ILeaveDayBreakdownEntry[];
  impactedSessions: ImpactedSessionSummary[];
  countedDays: number;
  errors: string[];
} {
  const {
    fromDateKey,
    toDateKey,
    durationMode,
    halfDaySession,
    periodSelections,
    policy,
    timeConfig,
    splitSlot,
    dayByKey,
    existingCoveredDates,
    timetableId,
  } = params;
  const errors: string[] = [];
  const requestedKeys = fromDateKey <= toDateKey ? enumerateDateKeys(fromDateKey, toDateKey) : [];
  const dayBreakdown: ILeaveDayBreakdownEntry[] = [];
  const impactedSessions: ImpactedSessionSummary[] = [];

  for (const dk of requestedKeys) {
    const dayDoc = dayByKey.get(dk);
    const classification = dayDoc?.classification || 'WORKING_FULL';
    const sessionsOnDay = (dayDoc?.sessions || []).filter(
      (s: ProjectedSessionItem) =>
        s.status !== 'CANCELLED' && s.coverageStatus !== 'SUBSTITUTING'
    );

    if (policy.requiresMatchingRestrictedHoliday && classification !== 'RESTRICTED_HOLIDAY') {
      const hasRhEvent = (dayDoc?.events || []).some((e: any) => e.type === 'RESTRICTED_HOLIDAY');
      if (!hasRhEvent) {
        errors.push(`${dk} is not marked as a Restricted Holiday in the academic calendar.`);
      }
    }

    const impactedOnDay = sessionsOnDay.filter((s: ProjectedSessionItem) =>
      doesLeaveSlotOverlapSession({
        durationMode,
        halfDaySession,
        splitSlot,
        periodSelections,
        dateKey: dk,
        sessionSlot: s.slot,
        sessionDuration: s.duration,
      })
    );

    for (const s of impactedOnDay) {
      impactedSessions.push({
        dateKey: dk,
        sessionId: s.baseSessionId || s.id,
        timetableId,
        day: s.day,
        slot: s.slot,
        duration: s.duration,
        sessionType: s.sessionType,
        courseId: s.courseId,
        courseCode: s.courseCode,
        courseName: s.courseName,
        cohortId: s.cohortId,
        cohortCode: s.cohortCode,
        venueId: s.venueId,
        venueCode: s.venueCode,
      });
    }

    if (durationMode === 'HALF_DAY') {
      const working = isWorkingDayClassification(classification);
      if (!working) {
        errors.push(`Cannot apply half-day leave on non-working day ${dk} (${classification}).`);
      }
      const isHoliday =
        classification === 'HOLIDAY' ||
        classification === 'RESTRICTED_HOLIDAY' ||
        classification === 'VACATION';
      dayBreakdown.push({
        dateKey: dk,
        dayStatus: classification,
        baseWeight: working ? 0.5 : 0,
        countedWeight: working ? 0.5 : 0,
        reason: working
          ? 'HALF_WORKING_DAY'
          : isHoliday
            ? 'HOLIDAY_EXCLUDED'
            : 'WEEKLY_OFF_EXCLUDED',
        impactSlotCount: working ? impactedOnDay.length : 0,
      });
      continue;
    }

    if (durationMode === 'PERIOD_WISE') {
      const working = isWorkingDayClassification(classification);
      if (!working) {
        errors.push(`Cannot apply period-wise leave on non-working day ${dk} (${classification}).`);
      }
      const selectedCount =
        (periodSelections || []).find((p) => p.dateKey === dk)?.periods.length || 0;
      const fraction =
        Math.round(
          (Math.min(timeConfig.slotsPerDay, selectedCount) / Math.max(1, timeConfig.slotsPerDay)) * 100
        ) / 100;
      const isHoliday =
        classification === 'HOLIDAY' ||
        classification === 'RESTRICTED_HOLIDAY' ||
        classification === 'VACATION';
      dayBreakdown.push({
        dateKey: dk,
        dayStatus: classification,
        baseWeight: working ? fraction : 0,
        countedWeight: working ? fraction : 0,
        reason: working
          ? 'PERIOD_WISE'
          : isHoliday
            ? 'HOLIDAY_EXCLUDED'
            : 'WEEKLY_OFF_EXCLUDED',
        impactSlotCount: working ? impactedOnDay.length : 0,
      });
      continue;
    }

    // FULL_DAY
    if (isWorkingDayClassification(classification)) {
      const w =
        classification === 'WORKING_HALF' && policy.includeHalfWorkingDayAs === 'HALF' ? 0.5 : 1;
      dayBreakdown.push({
        dateKey: dk,
        dayStatus: classification,
        baseWeight: w,
        countedWeight: w,
        reason:
          classification === 'EXAM'
            ? 'EXAM_DAY'
            : classification === 'WORKING_HALF'
              ? 'HALF_WORKING_DAY'
              : 'WORKING_DAY',
        impactSlotCount: impactedOnDay.length,
      });
    } else {
      const isHoliday =
        classification === 'HOLIDAY' ||
        classification === 'RESTRICTED_HOLIDAY' ||
        classification === 'VACATION';
      dayBreakdown.push({
        dateKey: dk,
        dayStatus: classification,
        baseWeight: 0,
        countedWeight: 0,
        reason: isHoliday ? 'HOLIDAY_EXCLUDED' : 'WEEKLY_OFF_EXCLUDED',
        impactSlotCount: 0,
      });
    }
  }

  // Apply Sandwich Rule for FULL_DAY leave spans
  if (durationMode === 'FULL_DAY' && requestedKeys.length > 0) {
    if (policy.sandwichMode === 'ENCLOSED_ONLY' || policy.sandwichMode === 'ENCLOSED_AND_ADJACENT') {
      let firstWorkIdx = -1;
      let lastWorkIdx = -1;
      dayBreakdown.forEach((entry, idx) => {
        if (entry.baseWeight > 0) {
          if (firstWorkIdx === -1) firstWorkIdx = idx;
          lastWorkIdx = idx;
        }
      });
      if (firstWorkIdx !== -1 && lastWorkIdx > firstWorkIdx) {
        for (let i = firstWorkIdx + 1; i < lastWorkIdx; i++) {
          const entry = dayBreakdown[i];
          if (entry.baseWeight === 0 && isNonWorkingBridgeClassification(entry.dayStatus)) {
            entry.countedWeight = 1;
            entry.reason =
              entry.dayStatus === 'HOLIDAY' ||
              entry.dayStatus === 'RESTRICTED_HOLIDAY' ||
              entry.dayStatus === 'VACATION'
                ? 'SANDWICH_HOLIDAY'
                : 'SANDWICH_WEEKLY_OFF';
          }
        }
      }
    }

    // ENCLOSED_AND_ADJACENT also bridges trailing/leading off-days between this request & abutting active leaves
    if (policy.sandwichMode === 'ENCLOSED_AND_ADJACENT') {
      const bridgeList: ILeaveDayBreakdownEntry[] = [];
      const backGap: string[] = [];
      for (let step = 1; step <= 7; step++) {
        const checkKey = addDaysToDateKey(fromDateKey, -step);
        const dStatus = dayByKey.get(checkKey)?.classification || 'WORKING_FULL';
        if (isNonWorkingBridgeClassification(dStatus)) {
          backGap.push(checkKey);
        } else {
          if (backGap.length > 0 && (existingCoveredDates.get(checkKey)?.length || 0) > 0) {
            for (const gKey of backGap) {
              const gStatus = dayByKey.get(gKey)?.classification || 'WEEKLY_OFF';
              const alreadyInReq = dayBreakdown.find((b) => b.dateKey === gKey);
              if (alreadyInReq) {
                alreadyInReq.countedWeight = 1;
                alreadyInReq.reason =
                  gStatus === 'HOLIDAY' ? 'SANDWICH_HOLIDAY' : 'SANDWICH_WEEKLY_OFF';
              } else {
                bridgeList.push({
                  dateKey: gKey,
                  dayStatus: gStatus,
                  baseWeight: 0,
                  countedWeight: 1,
                  reason:
                    gStatus === 'HOLIDAY' || gStatus === 'VACATION'
                      ? 'SANDWICH_HOLIDAY'
                      : 'SANDWICH_WEEKLY_OFF',
                  impactSlotCount: 0,
                });
              }
            }
          }
          break;
        }
      }
      if (bridgeList.length > 0) {
        dayBreakdown.unshift(...bridgeList.reverse());
      }
    }
  }

  const countedDays =
    Math.round(dayBreakdown.reduce((acc, item) => acc + item.countedWeight, 0) * 100) / 100;

  return { dayBreakdown, impactedSessions, countedDays, errors };
}

export async function previewLeaveApplication(params: {
  institutionId: string;
  educatorId: string;
  applicantUserId: string;
  applicantRole: string;
  input: LeavePreviewRequest;
  redisUrl?: string;
}): Promise<LeavePreviewResult> {
  return TenantContext.run(params.institutionId, async () => {
    const errors: string[] = [];
    const {
      leaveCode,
      fromDateKey,
      toDateKey,
      durationMode,
      halfDaySession,
      periodSelections,
      proposedSubstituteEducatorId,
    } = params.input;

    const [inst, educator, policies, settings] = await Promise.all([
      Institution.findById(params.institutionId).select('timezone timeConfig workingWeekConfig').lean(),
      Educator.findById(params.educatorId).lean(),
      ensureDefaultLeavePolicies(params.institutionId, false),
      getInstitutionLeaveSettings(params.institutionId),
    ]);

    if (!educator) {
      throw Object.assign(new Error('Linked educator record not found.'), { status: 404 });
    }
    if (educator.leaveEligible === false) {
      errors.push('Your educator profile is marked ineligible for leave applications.');
    }

    const policy = policies.find((p) => p.code === leaveCode.toUpperCase());
    if (!policy) {
      throw Object.assign(new Error(`Leave type '${leaveCode}' is not active or does not exist.`), {
        status: 404,
      });
    }

    if (fromDateKey > toDateKey) {
      errors.push('Start date must be on or before end date.');
    }

    const spanDays = fromDateKey <= toDateKey ? daysBetweenDateKeys(fromDateKey, toDateKey) + 1 : 0;
    if (spanDays > 180) {
      errors.push('Single leave request cannot exceed 180 calendar days.');
    }

    if (durationMode === 'HALF_DAY') {
      if (!policy.allowHalfDay) {
        errors.push(`Half-day requests are not enabled for ${policy.name} (${policy.code}).`);
      }
      if (fromDateKey !== toDateKey) {
        errors.push('Half-day leave must start and end on the same calendar date.');
      }
      if (!halfDaySession) {
        errors.push('Select First Half or Second Half for half-day leave.');
      }
    }

    if (durationMode === 'PERIOD_WISE') {
      if (!policy.allowPeriodWise) {
        errors.push(`Period-wise short leave is not enabled for ${policy.name} (${policy.code}).`);
      }
      if (fromDateKey !== toDateKey) {
        errors.push('Period-wise leave applies to a single date per request.');
      }
      if (!periodSelections || periodSelections.length === 0 || periodSelections[0].periods.length === 0) {
        errors.push('Select at least one period for period-wise leave.');
      }
    }

    const tz = inst?.timezone || 'Asia/Kolkata';
    const todayKey = getTodayDateKeyInTimeZone(tz);
    const leadDays = daysBetweenDateKeys(todayKey, fromDateKey);
    if (leadDays < 0) {
      if (!policy.allowRetroactive) {
        errors.push(`${policy.name} (${policy.code}) cannot be applied retroactively for past dates.`);
      } else if (Math.abs(leadDays) > policy.maxRetroactiveDays) {
        errors.push(
          `Retroactive ${policy.code} applications are limited to ${policy.maxRetroactiveDays} day(s) in the past.`
        );
      }
    } else if (leadDays < policy.minNoticeDays) {
      errors.push(
        `${policy.name} (${policy.code}) requires at least ${policy.minNoticeDays} day(s) of advance notice.`
      );
    }

    const { academicYear, balances } = await ensureEducatorLeaveBalances(
      params.institutionId,
      params.educatorId
    );
    const matchingBal = balances.find((b) => b.leaveCode === policy.code);
    const availableBefore = matchingBal ? matchingBal.availableDays : 0;

    // Project a +-10 day padded window around [fromDateKey, toDateKey] when ENCLOSED_AND_ADJACENT is active
    const padDays = policy.sandwichMode === 'ENCLOSED_AND_ADJACENT' ? 10 : 0;
    const projFrom = addDaysToDateKey(fromDateKey, -padDays);
    const projTo = addDaysToDateKey(toDateKey, padDays);

    const projection = await resolveDateRange(params.institutionId, {
      from: projFrom,
      to: projTo,
      academicYearId: academicYear?._id?.toString(),
      educatorId: params.educatorId,
      includeSessions: true,
      redisUrl: params.redisUrl,
      bypassCache: true,
    });

    const dayByKey = new Map(projection.days.map((d) => [d.dateKey, d]));
    const timeConfig = inst?.timeConfig || cloneDefaultTimeConfig();
    const splitSlot = resolveHalfDaySplitSlot(timeConfig, settings.halfDaySplitSlot);

    // Fetch existing active requests across padded span (for overlaps & adjacent sandwich/combination rules)
    const existingRequests = await LeaveRequest.find({
      institutionId: new Types.ObjectId(params.institutionId),
      educatorId: new Types.ObjectId(params.educatorId),
      status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] },
      fromDateKey: { $lte: projTo },
      toDateKey: { $gte: projFrom },
    }).lean();

    // Build working-day set of existing requests for adjacent bridging
    const existingCoveredDates = new Map<string, any[]>();
    for (const req of existingRequests) {
      for (const dk of enumerateDateKeys(req.fromDateKey, req.toDateKey)) {
        const list = existingCoveredDates.get(dk) || [];
        list.push(req);
        existingCoveredDates.set(dk, list);
      }
    }

    // Overlap check within [fromDateKey, toDateKey]
    for (const dk of enumerateDateKeys(fromDateKey, toDateKey)) {
      const sameDayExisting = existingCoveredDates.get(dk) || [];
      for (const exReq of sameDayExisting) {
        if (durationMode === 'FULL_DAY' || exReq.durationMode === 'FULL_DAY') {
          errors.push(`Overlaps existing ${exReq.leaveCode} (${exReq.status}) leave covering ${dk}.`);
          break;
        }
        if (durationMode === 'HALF_DAY' && exReq.durationMode === 'HALF_DAY') {
          if (halfDaySession === exReq.halfDaySession) {
            errors.push(
              `Overlaps existing ${exReq.leaveCode} ${exReq.halfDaySession} leave on ${dk}.`
            );
            break;
          }
          // Different half on same day: check combination rule!
          if (
            exReq.leaveCode !== policy.code &&
            (!Array.isArray(policy.allowCombineWithCodes) ||
              !policy.allowCombineWithCodes.includes(exReq.leaveCode))
          ) {
            errors.push(
              `${policy.code} cannot be combined with existing ${exReq.leaveCode} on ${dk}.`
            );
          }
        }
        if (durationMode === 'PERIOD_WISE' && exReq.durationMode === 'PERIOD_WISE') {
          const reqPeriods = new Set(
            (periodSelections || []).find((p) => p.dateKey === dk)?.periods || []
          );
          const exPeriods = (exReq.periodSelections || []).find((p: any) => p.dateKey === dk)?.periods || [];
          const clash = exPeriods.filter((p: number) => reqPeriods.has(p));
          if (clash.length > 0) {
            errors.push(`Period(s) ${clash.join(', ')} already covered by ${exReq.leaveCode} on ${dk}.`);
          }
        }
        if (
          (durationMode === 'HALF_DAY' && exReq.durationMode === 'PERIOD_WISE') ||
          (durationMode === 'PERIOD_WISE' && exReq.durationMode === 'HALF_DAY')
        ) {
          const targetHalf = durationMode === 'HALF_DAY' ? halfDaySession : exReq.halfDaySession;
          const targetPeriods =
            durationMode === 'PERIOD_WISE'
              ? (periodSelections || []).find((p) => p.dateKey === dk)?.periods || []
              : (exReq.periodSelections || []).find((p: any) => p.dateKey === dk)?.periods || [];
          const overlapsHalf = targetPeriods.some((p: number) =>
            targetHalf === 'FIRST_HALF' ? p < splitSlot : p >= splitSlot
          );
          if (overlapsHalf) {
            errors.push(
              `Overlaps existing ${exReq.leaveCode} (${exReq.durationMode}) leave on ${dk}.`
            );
            break;
          }
          if (
            exReq.leaveCode !== policy.code &&
            (!Array.isArray(policy.allowCombineWithCodes) ||
              !policy.allowCombineWithCodes.includes(exReq.leaveCode))
          ) {
            errors.push(
              `${policy.code} cannot be combined with existing ${exReq.leaveCode} on ${dk}.`
            );
          }
        }
      }
    }

    // Evaluate day-by-day base weights & impacted sessions via shared single source of truth
    const requestedKeys = fromDateKey <= toDateKey ? enumerateDateKeys(fromDateKey, toDateKey) : [];
    const activeTt = await Timetable.findOne({ institutionId: new Types.ObjectId(params.institutionId), status: 'PUBLISHED' })
      .sort({ publishedAt: -1, version: -1 })
      .select('_id')
      .lean();
    const timetableId = activeTt?._id?.toString() || '';

    const evaluated = evaluateLeaveSpanBreakdown({
      fromDateKey,
      toDateKey,
      durationMode,
      halfDaySession,
      periodSelections,
      policy,
      timeConfig,
      splitSlot,
      dayByKey,
      existingCoveredDates,
      timetableId,
    });
    const { dayBreakdown, impactedSessions, countedDays } = evaluated;
    errors.push(...evaluated.errors);

    if (countedDays <= 0 && requestedKeys.length > 0 && errors.length === 0) {
      errors.push(
        'Selected dates contain zero chargeable working days under this leave policy (only holidays or weekly offs).'
      );
    }

    if (typeof policy.maxConsecutiveDays === 'number' && countedDays > policy.maxConsecutiveDays) {
      errors.push(
        `${policy.name} (${policy.code}) allows at most ${policy.maxConsecutiveDays} consecutive day(s) per request.`
      );
    }

    const availableAfter = policy.isUncapped
      ? availableBefore
      : Math.round((availableBefore - countedDays) * 100) / 100;

    if (!policy.isUncapped && countedDays > availableBefore + 1e-6) {
      errors.push(
        `Insufficient ${policy.code} balance: requires ${countedDays} day(s), available ${availableBefore} day(s).`
      );
    }

    const requiresDocument =
      Boolean(policy.requiresDocument) ||
      (typeof policy.requireDocumentAfterDays === 'number' &&
        countedDays > policy.requireDocumentAfterDays);

    const { chain, fallbackApproverUserId } = await resolveApprovalChain({
      institutionId: params.institutionId,
      applicantUserId: params.applicantUserId,
      applicantRole: params.applicantRole,
      applicantDepartmentId: educator.departmentId?.toString(),
      policy,
      settings,
      countedDays,
    });

    // Optional server-side peer substitute eligibility check (non-blocking if omitted)
    let peerValidation: LeavePreviewResult['peerValidation'];
    if (proposedSubstituteEducatorId) {
      if (!settings.allowTeacherPeerProposal) {
        errors.push('Peer substitute suggestion is disabled by institute policy.');
      } else if (proposedSubstituteEducatorId === params.educatorId) {
        errors.push('You cannot suggest yourself as a substitute.');
      } else if (Types.ObjectId.isValid(proposedSubstituteEducatorId)) {
        const peerEd = await Educator.findOne({
          _id: new Types.ObjectId(proposedSubstituteEducatorId),
          institutionId: new Types.ObjectId(params.institutionId),
        })
          .select('name')
          .lean();
        if (!peerEd) {
          errors.push('Suggested peer educator was not found in this institution.');
        } else {
          // Check peer availability lazily via import-free slot overlap if sessions impacted
          peerValidation = {
            eligible: true,
            educatorId: peerEd._id.toString(),
            educatorName: peerEd.name,
          };
        }
      } else {
        errors.push('Invalid proposedSubstituteEducatorId format.');
      }
    }

    return {
      valid: errors.length === 0,
      validationErrors: errors,
      academicYearId: academicYear?._id?.toString() || '',
      termId: projection.term?.id,
      policy: {
        id: policy._id.toString(),
        code: policy.code,
        name: policy.name,
        category: policy.category,
        sandwichMode: policy.sandwichMode,
        requiresDocument: Boolean(policy.requiresDocument),
        requireDocumentAfterDays: policy.requireDocumentAfterDays,
        isPaid: policy.isPaid,
        isUncapped: policy.isUncapped,
      },
      countedDays,
      availableBefore,
      availableAfter,
      requiresDocument,
      dayBreakdown,
      impactedSessions,
      approvalChainPreview: chain,
      fallbackApproverUserId,
      ...(peerValidation ? { peerValidation } : {}),
    };
  });
}

export { computeAvailableDays };
