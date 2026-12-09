import { Types } from 'mongoose';
import {
  addDaysToDateKey,
  cloneDefaultTimeConfig,
  enumerateDateKeys,
  resolveHalfDaySplitSlot,
  type EnvConfig,
} from '@chronosai/shared-types';
import {
  CalendarDayException,
  Institution,
  LeavePolicyConfig,
  LeaveRequest,
  SubstitutionAssignment,
  Timetable,
  User,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { invalidateTenantCalendarCache } from './calendarCacheService.js';
import { resolveDateRange } from './calendarProjectionService.js';
import {
  getInstitutionLeaveSettings,
  increaseBalanceForRecalc,
  refundUsedBalance,
  releasePendingBalance,
} from './leavePolicyService.js';
import { evaluateLeaveSpanBreakdown } from './leaveRulesEngine.js';
import { runWithOptionalTransaction } from './leaveOccupancyService.js';
import { dispatchNotification } from './notificationService.js';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface LeaveRecalcSummary {
  recalculatedCount: number;
  adjustedRequestIds: string[];
  cancelledSubstitutionsCount: number;
}

export async function recalculateLeavesForCalendarChange(params: {
  institutionId: string;
  fromDateKey: string;
  toDateKey: string;
  actorUserId?: string;
  config?: EnvConfig;
  reason?: string;
}): Promise<LeaveRecalcSummary> {
  return TenantContext.run(params.institutionId, async () => {
    const instObjId = new Types.ObjectId(params.institutionId);
    const padFrom = addDaysToDateKey(params.fromDateKey, -10);
    const padTo = addDaysToDateKey(params.toDateKey, 10);

    const activeLeaves = await LeaveRequest.find({
      institutionId: instObjId,
      status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] },
      fromDateKey: { $lte: padTo },
      toDateKey: { $gte: padFrom },
    }).lean();

    if (activeLeaves.length === 0) {
      return { recalculatedCount: 0, adjustedRequestIds: [], cancelledSubstitutionsCount: 0 };
    }

    const [inst, policies, settings, activeTt] = await Promise.all([
      Institution.findById(instObjId).select('timeConfig').lean(),
      LeavePolicyConfig.find({ institutionId: instObjId }).lean(),
      getInstitutionLeaveSettings(params.institutionId),
      Timetable.findOne({ institutionId: instObjId, status: 'PUBLISHED' })
        .sort({ publishedAt: -1, version: -1 })
        .select('_id')
        .lean(),
    ]);

    const policyById = new Map(policies.map((p) => [p._id.toString(), p]));
    const policyByCode = new Map(policies.map((p) => [p.code, p]));
    const timeConfig = inst?.timeConfig || cloneDefaultTimeConfig();
    const splitSlot = resolveHalfDaySplitSlot(timeConfig, settings.halfDaySplitSlot);
    const timetableId = activeTt?._id?.toString() || '';

    // Group intersecting requests by educatorId so we project each educator's span cleanly
    const byEducator = new Map<string, typeof activeLeaves>();
    for (const lr of activeLeaves) {
      const edKey = lr.educatorId.toString();
      const list = byEducator.get(edKey) || [];
      list.push(lr);
      byEducator.set(edKey, list);
    }

    const adjustedRequestIds: string[] = [];
    let cancelledSubstitutionsCount = 0;

    for (const [educatorId, edLeaves] of byEducator.entries()) {
      let minKey = edLeaves[0].fromDateKey;
      let maxKey = edLeaves[0].toDateKey;
      for (const lr of edLeaves) {
        if (lr.fromDateKey < minKey) minKey = lr.fromDateKey;
        if (lr.toDateKey > maxKey) maxKey = lr.toDateKey;
      }

      const projFrom = addDaysToDateKey(minKey, -10);
      const projTo = addDaysToDateKey(maxKey, 10);

      const projection = await resolveDateRange(params.institutionId, {
        from: projFrom,
        to: projTo,
        academicYearId: edLeaves[0].academicYearId?.toString(),
        educatorId,
        includeSessions: true,
        redisUrl: params.config?.REDIS_URL,
        bypassCache: true,
      });

      const dayByKey = new Map(projection.days.map((d) => [d.dateKey, d]));

      const allEdActive = await LeaveRequest.find({
        institutionId: instObjId,
        educatorId: new Types.ObjectId(educatorId),
        status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] },
        fromDateKey: { $lte: projTo },
        toDateKey: { $gte: projFrom },
      }).lean();

      for (const req of edLeaves) {
        const policy = policyById.get(req.policyId?.toString()) || policyByCode.get(req.leaveCode);
        if (!policy) continue;

        const existingCoveredDates = new Map<string, any[]>();
        for (const other of allEdActive) {
          if (other._id.toString() === req._id.toString()) continue;
          for (const dk of enumerateDateKeys(other.fromDateKey, other.toDateKey)) {
            const arr = existingCoveredDates.get(dk) || [];
            arr.push(other);
            existingCoveredDates.set(dk, arr);
          }
        }

        const evaluated = evaluateLeaveSpanBreakdown({
          fromDateKey: req.fromDateKey,
          toDateKey: req.toDateKey,
          durationMode: req.durationMode,
          halfDaySession: req.halfDaySession,
          periodSelections: req.periodSelections,
          policy,
          timeConfig,
          splitSlot,
          dayByKey,
          existingCoveredDates,
          timetableId,
        });

        const oldCounted = round2(req.countedDays);
        const newCounted = round2(evaluated.countedDays);
        const delta = round2(newCounted - oldCounted);

        const prevBreakdownJson = JSON.stringify(
          (req.dayBreakdown || []).map((b) => ({
            d: b.dateKey,
            s: b.dayStatus,
            w: b.countedWeight,
            r: b.reason,
          }))
        );
        const nextBreakdownJson = JSON.stringify(
          evaluated.dayBreakdown.map((b) => ({
            d: b.dateKey,
            s: b.dayStatus,
            w: b.countedWeight,
            r: b.reason,
          }))
        );

        if (delta === 0 && prevBreakdownJson === nextBreakdownJson) {
          continue;
        }

        // Update LeaveRequest + LeaveBalance + LeaveLedgerEntry atomically
        const recalcReason =
          params.reason || `Calendar update recalculated ${req.leaveCode} (${req.fromDateKey}..${req.toDateKey})`;

        const updatedReq = await runWithOptionalTransaction(async (session) => {
          const claimed = await LeaveRequest.findOneAndUpdate(
            { _id: req._id, institutionId: instObjId, status: req.status, __v: req.__v },
            {
              $set: {
                dayBreakdown: evaluated.dayBreakdown,
                countedDays: newCounted,
                impactedSessionCount: evaluated.impactedSessions.length,
              },
              $inc: { __v: 1 },
            },
            { returnDocument: 'after', ...(session ? { session } : {}) }
          );
          if (!claimed) return null;

          if (delta < 0) {
            const refundDays = Math.abs(delta);
            if (req.status === 'APPROVED') {
              await refundUsedBalance({
                institutionId: params.institutionId,
                academicYearId: req.academicYearId.toString(),
                educatorId,
                leaveCode: req.leaveCode,
                days: refundDays,
                leaveRequestId: req._id.toString(),
                actorUserId: params.actorUserId,
                reason: recalcReason,
                entryType: 'HOLIDAY_RECALC_ADJUST',
                session,
              });
            } else {
              await releasePendingBalance({
                institutionId: params.institutionId,
                academicYearId: req.academicYearId.toString(),
                educatorId,
                leaveCode: req.leaveCode,
                days: refundDays,
                leaveRequestId: req._id.toString(),
                actorUserId: params.actorUserId,
                reason: recalcReason,
                entryType: 'HOLIDAY_RECALC_ADJUST',
                session,
              });
            }
          } else if (delta > 0) {
            await increaseBalanceForRecalc({
              institutionId: params.institutionId,
              academicYearId: req.academicYearId.toString(),
              educatorId,
              leaveCode: req.leaveCode,
              targetField: req.status === 'APPROVED' ? 'usedDays' : 'pendingDays',
              days: delta,
              leaveRequestId: req._id.toString(),
              actorUserId: params.actorUserId,
              reason: recalcReason,
              session,
            });
          }

          return claimed;
        });
        if (!updatedReq) continue;

        adjustedRequestIds.push(req._id.toString());

        // Cancel SubstitutionAssignments on dates that are now non-working / 0 weight
        const zeroWeightDates = evaluated.dayBreakdown
          .filter((b) => b.countedWeight === 0)
          .map((b) => b.dateKey);

        if (req.status === 'APPROVED' && zeroWeightDates.length > 0) {
          const impactedSubs = await SubstitutionAssignment.find({
            institutionId: instObjId,
            leaveRequestId: req._id,
            dateKey: { $in: zeroWeightDates },
            status: { $ne: 'CANCELLED' },
          });

          if (impactedSubs.length > 0) {
            const exIds = impactedSubs
              .map((s) => s.calendarDayExceptionId)
              .filter((id): id is Types.ObjectId => Boolean(id));
            if (exIds.length > 0) {
              await CalendarDayException.deleteMany({ _id: { $in: exIds } });
            }

            const notifySubIds = Array.from(
              new Set(
                impactedSubs
                  .filter((s) => s.substituteEducatorId && ['ASSIGNED', 'PROPOSED'].includes(s.status))
                  .map((s) => s.substituteEducatorId!.toString())
              )
            );

            await SubstitutionAssignment.updateMany(
              { _id: { $in: impactedSubs.map((s) => s._id) } },
              { $set: { status: 'CANCELLED' }, $unset: { calendarDayExceptionId: 1 } }
            );
            cancelledSubstitutionsCount += impactedSubs.length;

            const remainingCovered = await SubstitutionAssignment.countDocuments({
              institutionId: instObjId,
              leaveRequestId: req._id,
              status: { $in: ['ASSIGNED', 'COMPLETED'] },
            });
            await LeaveRequest.updateOne(
              { _id: req._id },
              { $set: { coveredSessionCount: remainingCovered } }
            );

            if (params.config && notifySubIds.length > 0) {
              const subUsers = await User.find({
                institutionId: instObjId,
                educatorId: { $in: notifySubIds.map((id) => new Types.ObjectId(id)) },
                status: 'ACTIVE',
              })
                .select('_id educatorId')
                .lean();
              await Promise.all(
                subUsers.map((su) =>
                  dispatchNotification(
                    {
                      institutionId: params.institutionId,
                      recipientUserId: su._id.toString(),
                      educatorId: su.educatorId?.toString(),
                      type: 'SUBSTITUTION_CANCELLED',
                      title: 'Substitution Cancelled (Calendar Update)',
                      body: `Academic calendar change removed teaching on ${zeroWeightDates.join(', ')}; your substitution duty was cancelled.`,
                      deepLink: '/app/teacher?tab=timetable',
                    },
                    params.config!
                  )
                )
              );
            }
          }
        }

        if (params.config && delta !== 0) {
          await dispatchNotification(
            {
              institutionId: params.institutionId,
              recipientUserId: req.submittedByUserId.toString(),
              educatorId,
              type: 'LEAVE_RECALCULATED',
              title: `Leave Recalculated (${req.leaveCode})`,
              body:
                delta < 0
                  ? `Calendar update reduced ${req.leaveCode} (${req.fromDateKey}–${req.toDateKey}) from ${oldCounted} to ${newCounted} day(s); ${Math.abs(delta)} day(s) refunded.`
                  : `Calendar update adjusted ${req.leaveCode} (${req.fromDateKey}–${req.toDateKey}) from ${oldCounted} to ${newCounted} day(s).`,
              deepLink: '/app/teacher?tab=leave',
              metadata: { leaveRequestId: req._id.toString(), oldCountedDays: oldCounted, newCountedDays: newCounted },
            },
            params.config
          );
        }
      }
    }

    if (adjustedRequestIds.length > 0 || cancelledSubstitutionsCount > 0) {
      await invalidateTenantCalendarCache(params.institutionId, params.config?.REDIS_URL);
    }

    return {
      recalculatedCount: adjustedRequestIds.length,
      adjustedRequestIds,
      cancelledSubstitutionsCount,
    };
  });
}
