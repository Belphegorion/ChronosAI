import { Types } from 'mongoose';
import {
  addDaysToDateKey,
  cloneDefaultTimeConfig,
  computeSlotTimeWindow,
  type EnvConfig,
} from '@chronosai/shared-types';
import {
  CalendarDayException,
  CourseOffering,
  Educator,
  ExamTimetable,
  Institution,
  LeaveRequest,
  SubstitutionAssignment,
  Timetable,
  User,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { invalidateTenantCalendarCache } from './calendarCacheService.js';
import { getInstitutionLeaveSettings } from './leavePolicyService.js';
import { doesLeaveSlotOverlapSession } from './leaveRulesEngine.js';
import { resolveHalfDaySplitSlot } from '@chronosai/shared-types';
import { dispatchNotification } from './notificationService.js';
import { parseDateKeyToUtcDate, getIsoWeekday } from '../utils/dateKeys.js';
import { recordAuditLog } from '../utils/auditLogger.js';

export interface SubstitutionCandidateView {
  educatorId: string;
  employeeCode: string;
  name: string;
  departmentId: string;
  hasAccount: boolean;
  eligible: boolean;
  score: number;
  dailyLoadHours: number;
  maxHoursPerDay: number;
  weeklyLoadHours: number;
  maxHoursPerWeek: number;
  substitutionsThisWeek: number;
  substitutionsThisTerm: number;
  createsConsecutiveOverload: boolean;
  reasons: string[];
  exclusionReasons: string[];
  hasPendingLeave: boolean;
}

function parseMinutesFromClock(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

export async function rankSubstitutionCandidates(params: {
  institutionId: string;
  assignmentId?: string;
  dateKey: string;
  day?: number;
  period: number;
  duration: number;
  courseId: string;
  cohortId: string;
  departmentId: string;
  leaveEducatorId: string;
}): Promise<{ candidates: SubstitutionCandidateView[]; sessionSummary: Record<string, any> }> {
  return TenantContext.run(params.institutionId, async () => {
    const settings = await getInstitutionLeaveSettings(params.institutionId);
    const instObjId = new Types.ObjectId(params.institutionId);
    const isoDay = params.day || getIsoWeekday(params.dateKey);
    const slotDuration = Math.max(1, params.duration);
    const targetEndSlot = params.period + slotDuration - 1;

    const weekStartKey = addDaysToDateKey(params.dateKey, -(isoDay - 1));
    const weekEndKey = addDaysToDateKey(weekStartKey, 6);
    const termFromKey = addDaysToDateKey(params.dateKey, -90);
    const termToKey = addDaysToDateKey(params.dateKey, 90);

    const [inst, educators, timetableDoc, offerings, examDocs, overlappingLeaves, weekSubs, termSubs] =
      await Promise.all([
        Institution.findById(instObjId).select('timeConfig').lean(),
        Educator.find({ institutionId: instObjId }).lean(),
        Timetable.findOne({ institutionId: instObjId, status: 'PUBLISHED' })
          .sort({ publishedAt: -1, version: -1 })
          .lean(),
        CourseOffering.find({ institutionId: instObjId })
          .select('courseId cohortId educatorId')
          .lean(),
        ExamTimetable.find({
          institutionId: instObjId,
          status: 'PUBLISHED',
          startDateKey: { $lte: params.dateKey },
          endDateKey: { $gte: params.dateKey },
        }).lean(),
        LeaveRequest.find({
          institutionId: instObjId,
          status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] },
          fromDateKey: { $lte: params.dateKey },
          toDateKey: { $gte: params.dateKey },
        }).lean(),
        SubstitutionAssignment.find({
          institutionId: instObjId,
          dateKey: { $gte: weekStartKey, $lte: weekEndKey },
          status: { $in: ['ASSIGNED', 'COMPLETED', 'PROPOSED'] },
        }).lean(),
        SubstitutionAssignment.find({
          institutionId: instObjId,
          dateKey: { $gte: termFromKey, $lte: termToKey },
          status: { $in: ['ASSIGNED', 'COMPLETED'] },
        })
          .select('substituteEducatorId')
          .lean(),
      ]);

    const timeConfig = inst?.timeConfig || cloneDefaultTimeConfig();
    const splitSlot = resolveHalfDaySplitSlot(timeConfig, settings.halfDaySplitSlot);
    const targetWindow = computeSlotTimeWindow(timeConfig, params.period, slotDuration);
    const baseSessions = Array.isArray(timetableDoc?.sessions) ? timetableDoc.sessions : [];

    // Aggregate exam invigilators on target date overlapping slot clock window
    const examBusyEducators = new Set<string>();
    for (const ex of examDocs) {
      for (const entry of ex.entries || []) {
        if (entry.dateKey !== params.dateKey) continue;
        const exStart = parseMinutesFromClock(entry.startTime);
        const exEnd = parseMinutesFromClock(entry.endTime);
        if (exStart < targetWindow.endMinutes && exEnd > targetWindow.startMinutes) {
          for (const invId of entry.invigilatorIds || []) {
            examBusyEducators.add(invId.toString());
          }
        }
      }
    }

    // Index leaves covering target slot window
    const approvedLeaveEducators = new Set<string>();
    const pendingLeaveEducators = new Set<string>();
    for (const lr of overlappingLeaves) {
      const overlaps = doesLeaveSlotOverlapSession({
        durationMode: lr.durationMode,
        halfDaySession: lr.halfDaySession,
        splitSlot,
        periodSelections: lr.periodSelections,
        dateKey: params.dateKey,
        sessionSlot: params.period,
        sessionDuration: slotDuration,
      });
      if (!overlaps) continue;
      if (lr.status === 'APPROVED') {
        approvedLeaveEducators.add(lr.educatorId.toString());
      } else {
        pendingLeaveEducators.add(lr.educatorId.toString());
      }
    }

    // Index substitutions by educator on exact date, week, and term
    const sameSlotSubEducators = new Set<string>();
    const daySubHoursByEd = new Map<string, number>();
    const weekSubCountByEd = new Map<string, number>();
    const termSubCountByEd = new Map<string, number>();
    const daySlotsByEd = new Map<string, Set<number>>();

    for (const s of weekSubs) {
      const subEdId = s.substituteEducatorId?.toString();
      if (!subEdId) continue;
      if (params.assignmentId && s._id.toString() === params.assignmentId) continue;
      weekSubCountByEd.set(subEdId, (weekSubCountByEd.get(subEdId) || 0) + 1);
      if (s.dateKey === params.dateKey) {
        daySubHoursByEd.set(subEdId, (daySubHoursByEd.get(subEdId) || 0) + (s.sessionDuration || 1));
        const slotsSet = daySlotsByEd.get(subEdId) || new Set<number>();
        for (let k = s.period; k < s.period + (s.sessionDuration || 1); k++) {
          slotsSet.add(k);
          if (k >= params.period && k <= targetEndSlot) {
            sameSlotSubEducators.add(subEdId);
          }
        }
        daySlotsByEd.set(subEdId, slotsSet);
      }
    }

    for (const ts of termSubs) {
      const subEdId = ts.substituteEducatorId?.toString();
      if (!subEdId) continue;
      termSubCountByEd.set(subEdId, (termSubCountByEd.get(subEdId) || 0) + 1);
    }

    // Offering checks for qualification & cohort familiarity
    const cohortEducators = new Set<string>();
    const offeringCourseEducators = new Set<string>();
    for (const off of offerings) {
      const edId = off.educatorId?.toString();
      if (!edId) continue;
      if (off.cohortId?.toString() === params.cohortId) cohortEducators.add(edId);
      if (off.courseId?.toString() === params.courseId) offeringCourseEducators.add(edId);
    }

    const candidates: SubstitutionCandidateView[] = [];
    const w = settings.substitutionWeights;

    for (const ed of educators) {
      const edId = ed._id.toString();
      if (edId === params.leaveEducatorId) continue;

      const exclusions: string[] = [];
      const reasons: string[] = [];

      // Regular base timetable sessions for this educator
      const edBaseSessions = baseSessions.filter((bs: any) => bs.educatorId?.toString() === edId);
      const weeklyBaseHours = edBaseSessions.reduce(
        (acc: number, bs: any) => acc + (bs.duration ?? bs.durationSlots ?? 1),
        0
      );

      let dailyBaseHours = 0;
      const busySlotsToday = new Set<number>(daySlotsByEd.get(edId) || []);
      let timetableConflict = false;

      for (const bs of edBaseSessions) {
        const bDay = bs.day ?? bs.dayOfWeek;
        if (bDay !== isoDay) continue;
        const bStart = bs.slot ?? bs.startSlotIndex ?? 0;
        const bDur = bs.duration ?? bs.durationSlots ?? 1;
        dailyBaseHours += bDur;
        for (let slot = bStart; slot < bStart + bDur; slot++) {
          busySlotsToday.add(slot);
          if (slot >= params.period && slot <= targetEndSlot) {
            timetableConflict = true;
          }
        }
      }

      if (timetableConflict) {
        exclusions.push(`Scheduled class at P${params.period + 1}`);
      }
      if (examBusyEducators.has(edId)) {
        exclusions.push('Assigned to Exam Invigilation at this time');
      }
      if (approvedLeaveEducators.has(edId)) {
        exclusions.push('On Approved Leave');
      }
      if (sameSlotSubEducators.has(edId)) {
        exclusions.push(`Already covering another substitution at P${params.period + 1}`);
      }

      const subHoursToday = daySubHoursByEd.get(edId) || 0;
      const totalDayAfter = dailyBaseHours + subHoursToday + slotDuration;
      const totalWeekAfter =
        weeklyBaseHours +
        Array.from(weekSubs)
          .filter((s) => s.substituteEducatorId?.toString() === edId)
          .reduce((a, b) => a + (b.sessionDuration || 1), 0) +
        slotDuration;

      if (totalDayAfter > ed.maxHoursPerDay) {
        exclusions.push(`Exceeds maxHoursPerDay (${totalDayAfter}/${ed.maxHoursPerDay}h)`);
      }
      if (totalWeekAfter > ed.maxHoursPerWeek) {
        exclusions.push(`Exceeds maxHoursPerWeek (${totalWeekAfter}/${ed.maxHoursPerWeek}h)`);
      }

      const subsThisWeek = weekSubCountByEd.get(edId) || 0;
      if (subsThisWeek >= settings.maxSubstitutionsPerEducatorPerWeek) {
        exclusions.push(
          `Reached weekly substitution cap (${subsThisWeek}/${settings.maxSubstitutionsPerEducatorPerWeek})`
        );
      }

      // Compute consecutive streak including proposed slots
      const projectedSlots = new Set<number>(busySlotsToday);
      for (let slot = params.period; slot <= targetEndSlot; slot++) {
        projectedSlots.add(slot);
      }
      let longestStreak = 0;
      let curStreak = 0;
      for (let slot = 0; slot < (timeConfig.slotsPerDay || 7); slot++) {
        if (projectedSlots.has(slot)) {
          curStreak++;
          if (curStreak > longestStreak) longestStreak = curStreak;
        } else {
          curStreak = 0;
        }
      }
      const createsConsecutiveOverload = longestStreak >= settings.maxConsecutiveHoursAfterSub;

      let score = 0;
      const sameDept = ed.departmentId?.toString() === params.departmentId;
      if (sameDept) {
        score += w.sameDepartment;
        reasons.push('Same Dept');
      }

      const isCourseQualified =
        offeringCourseEducators.has(edId) ||
        (ed.qualifiedCourseIds || []).some((cid: any) => cid.toString() === params.courseId);
      if (isCourseQualified) {
        score += w.qualifiedCourse;
        reasons.push('Qualified Subject');
      }

      if (cohortEducators.has(edId)) {
        score += w.cohortFamiliarity;
        reasons.push('Teaches Cohort');
      }

      const headroom = Math.max(0, ed.maxHoursPerDay - (dailyBaseHours + subHoursToday));
      score += headroom * w.lowDailyLoad;
      reasons.push(`${dailyBaseHours + subHoursToday}/${ed.maxHoursPerDay}h today`);

      const subsThisTerm = termSubCountByEd.get(edId) || 0;
      score -= subsThisTerm * w.equityPenaltyPerSub;
      if (subsThisTerm === 0) {
        reasons.push('0 subs this term');
      } else {
        reasons.push(`${subsThisTerm} sub(s) this term`);
      }

      if (createsConsecutiveOverload) {
        score -= w.consecutivePenalty;
        reasons.push(`${longestStreak}h consecutive`);
      }

      const isUnavailablePref = (ed.unavailableSlots || []).some(
        (u: any) => u.day === isoDay && u.slot >= params.period && u.slot <= targetEndSlot
      );
      if (isUnavailablePref) {
        score -= w.unavailableSlotPenalty;
        reasons.push('Marked slot unavailable');
      }

      const hasPendingLeave = pendingLeaveEducators.has(edId);
      if (hasPendingLeave) {
        reasons.push('Pending leave warning');
      }

      candidates.push({
        educatorId: edId,
        employeeCode: ed.employeeCode,
        name: ed.name,
        departmentId: ed.departmentId?.toString() || '',
        hasAccount: Boolean(ed.userId),
        eligible: exclusions.length === 0,
        score: Math.round(score * 10) / 10,
        dailyLoadHours: dailyBaseHours + subHoursToday,
        maxHoursPerDay: ed.maxHoursPerDay,
        weeklyLoadHours: weeklyBaseHours,
        maxHoursPerWeek: ed.maxHoursPerWeek,
        substitutionsThisWeek: subsThisWeek,
        substitutionsThisTerm: subsThisTerm,
        createsConsecutiveOverload,
        reasons,
        exclusionReasons: exclusions,
        hasPendingLeave,
      });
    }

    // Eligible candidates sorted highest score first, followed by excluded candidates for manual override visibility
    candidates.sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      return b.score - a.score;
    });

    return {
      candidates,
      sessionSummary: {
        dateKey: params.dateKey,
        period: params.period,
        duration: slotDuration,
        timeWindow: targetWindow.rangeLabel,
      },
    };
  });
}

export async function assignSubstituteToAssignment(params: {
  institutionId: string;
  actorUserId: string;
  actorRole: string;
  actorDepartmentId?: string;
  assignmentId: string;
  substituteEducatorId: string;
  overrideSoftConstraint?: boolean;
  notes?: string;
  assignmentSource?: 'PEER_PROPOSED' | 'HOD_ASSIGNED' | 'AUTO_SUGGESTED';
  config?: Partial<EnvConfig>;
}) {
  return TenantContext.run(params.institutionId, async () => {
    const assignment = await SubstitutionAssignment.findOne({
      _id: new Types.ObjectId(params.assignmentId),
      institutionId: new Types.ObjectId(params.institutionId),
    });
    if (!assignment) {
      throw Object.assign(new Error('Substitution assignment not found.'), { status: 404 });
    }
    if (assignment.status === 'CANCELLED') {
      throw Object.assign(new Error('Cannot assign a substitute to a cancelled leave slot.'), { status: 409 });
    }
    if (
      params.actorRole === 'HOD' &&
      params.actorDepartmentId &&
      assignment.departmentId.toString() !== params.actorDepartmentId
    ) {
      throw Object.assign(
        new Error('HOD can only manage substitutions within their designated department.'),
        { status: 403 }
      );
    }

    const ranking = await rankSubstitutionCandidates({
      institutionId: params.institutionId,
      assignmentId: assignment._id.toString(),
      dateKey: assignment.dateKey,
      day: assignment.day,
      period: assignment.period,
      duration: assignment.sessionDuration,
      courseId: assignment.courseId.toString(),
      cohortId: assignment.cohortId.toString(),
      departmentId: assignment.departmentId.toString(),
      leaveEducatorId: assignment.leaveEducatorId.toString(),
    });

    const selected = ranking.candidates.find((c) => c.educatorId === params.substituteEducatorId);
    if (!selected) {
      throw Object.assign(new Error('Selected substitute educator was not found.'), { status: 404 });
    }
    if (!selected.eligible) {
      const hardReasons = selected.exclusionReasons.filter(
        (r) =>
          r.startsWith('Scheduled') ||
          r.startsWith('Assigned') ||
          r.startsWith('On Approved') ||
          r.startsWith('Already covering')
      );
      if (hardReasons.length > 0 || !params.overrideSoftConstraint) {
        throw Object.assign(
          new Error(`Candidate cannot cover this slot: ${selected.exclusionReasons.join('; ')}`),
          { status: 409 }
        );
      }
    }

    // Sync CalendarDayException cleanly
    const exDoc = await CalendarDayException.findOneAndUpdate(
      {
        institutionId: assignment.institutionId,
        timetableId: assignment.timetableId,
        dateKey: assignment.dateKey,
        baseSessionId: assignment.sessionId,
      },
      {
        $set: {
          institutionId: assignment.institutionId,
          timetableId: assignment.timetableId,
          date: parseDateKeyToUtcDate(assignment.dateKey),
          dateKey: assignment.dateKey,
          baseSessionId: assignment.sessionId,
          action: 'SUBSTITUTED',
          educatorId: new Types.ObjectId(params.substituteEducatorId),
          courseId: assignment.courseId,
          cohortId: assignment.cohortId,
          venueId: assignment.venueId,
          startSlotIndex: assignment.period,
          durationSlots: assignment.sessionDuration,
          sessionType: assignment.sessionType,
          reason: params.notes || 'Covered via approved leave substitution',
          createdBy: new Types.ObjectId(params.actorUserId),
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    assignment.substituteEducatorId = new Types.ObjectId(params.substituteEducatorId);
    assignment.assignmentSource = params.assignmentSource || 'HOD_ASSIGNED';
    assignment.status = 'ASSIGNED';
    assignment.assignedByUserId = new Types.ObjectId(params.actorUserId);
    assignment.assignedAt = new Date();
    assignment.notes = params.notes;
    assignment.calendarDayExceptionId = exDoc._id;

    try {
      await assignment.save();
    } catch (err: any) {
      if (err?.code === 11000) {
        throw Object.assign(
          new Error('Double-booking prevented: substitute already assigned to another class in this slot.'),
          { status: 409 }
        );
      }
      throw err;
    }

    // Recompute coveredSessionCount on LeaveRequest
    const coveredCount = await SubstitutionAssignment.countDocuments({
      institutionId: assignment.institutionId,
      leaveRequestId: assignment.leaveRequestId,
      status: { $in: ['ASSIGNED', 'COMPLETED'] },
    });
    await LeaveRequest.updateOne(
      { _id: assignment.leaveRequestId },
      { $set: { coveredSessionCount: coveredCount } }
    );

    await invalidateTenantCalendarCache(params.institutionId, params.config?.REDIS_URL);

    // Notify substitute educator IF they have an active login account (unlinked teachers are silently supported!)
    const subUser = await User.findOne({
      institutionId: assignment.institutionId,
      educatorId: new Types.ObjectId(params.substituteEducatorId),
      status: 'ACTIVE',
    })
      .select('_id')
      .lean();

    if (subUser) {
      await dispatchNotification(
        {
          institutionId: params.institutionId,
          recipientUserId: subUser._id.toString(),
          educatorId: params.substituteEducatorId,
          type: 'SUBSTITUTION_ASSIGNED',
          title: 'Substitution Duty Assigned',
          body: `You are scheduled to cover Period ${assignment.period + 1} on ${assignment.dateKey}.`,
          deepLink: `/app/teacher?tab=timetable&date=${assignment.dateKey}`,
          metadata: {
            assignmentId: assignment._id.toString(),
            dateKey: assignment.dateKey,
            period: assignment.period,
          },
        },
        params.config
      );
    }

    await recordAuditLog({
      institutionId: params.institutionId,
      userId: params.actorUserId,
      action: 'SUBSTITUTION_ASSIGNED',
      resourceType: 'SubstitutionAssignment',
      resourceId: assignment._id.toString(),
      diff: {
        substituteEducatorId: params.substituteEducatorId,
        dateKey: assignment.dateKey,
        period: assignment.period,
      },
    });

    return assignment.toObject();
  });
}

export async function unassignSubstitution(params: {
  institutionId: string;
  actorUserId: string;
  actorRole: string;
  actorDepartmentId?: string;
  assignmentId: string;
  config?: Partial<EnvConfig>;
}) {
  return TenantContext.run(params.institutionId, async () => {
    const assignment = await SubstitutionAssignment.findOne({
      _id: new Types.ObjectId(params.assignmentId),
      institutionId: new Types.ObjectId(params.institutionId),
    });
    if (!assignment) {
      throw Object.assign(new Error('Substitution assignment not found.'), { status: 404 });
    }
    if (
      params.actorRole === 'HOD' &&
      params.actorDepartmentId &&
      assignment.departmentId.toString() !== params.actorDepartmentId
    ) {
      throw Object.assign(
        new Error('HOD can only manage substitutions within their designated department.'),
        { status: 403 }
      );
    }

    const previousSubId = assignment.substituteEducatorId?.toString();
    if (assignment.calendarDayExceptionId) {
      await CalendarDayException.deleteOne({ _id: assignment.calendarDayExceptionId });
    }

    assignment.substituteEducatorId = undefined;
    assignment.assignmentSource = undefined;
    assignment.status = 'UNASSIGNED';
    assignment.calendarDayExceptionId = undefined;
    await assignment.save();

    const coveredCount = await SubstitutionAssignment.countDocuments({
      institutionId: assignment.institutionId,
      leaveRequestId: assignment.leaveRequestId,
      status: { $in: ['ASSIGNED', 'COMPLETED'] },
    });
    await LeaveRequest.updateOne(
      { _id: assignment.leaveRequestId },
      { $set: { coveredSessionCount: coveredCount } }
    );

    await invalidateTenantCalendarCache(params.institutionId, params.config?.REDIS_URL);

    if (previousSubId) {
      const prevUser = await User.findOne({
        institutionId: assignment.institutionId,
        educatorId: new Types.ObjectId(previousSubId),
        status: 'ACTIVE',
      })
        .select('_id')
        .lean();
      if (prevUser) {
        await dispatchNotification(
          {
            institutionId: params.institutionId,
            recipientUserId: prevUser._id.toString(),
            educatorId: previousSubId,
            type: 'SUBSTITUTION_CANCELLED',
            title: 'Substitution Duty Removed',
            body: `Your substitution assignment on ${assignment.dateKey} (Period ${assignment.period + 1}) has been released.`,
            deepLink: `/app/teacher?tab=timetable&date=${assignment.dateKey}`,
          },
          params.config
        );
      }
    }

    await recordAuditLog({
      institutionId: params.institutionId,
      userId: params.actorUserId,
      action: 'SUBSTITUTION_CANCELLED',
      resourceType: 'SubstitutionAssignment',
      resourceId: assignment._id.toString(),
      diff: { previousSubId, dateKey: assignment.dateKey, period: assignment.period },
    });

    return assignment.toObject();
  });
}
