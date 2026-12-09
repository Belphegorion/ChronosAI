import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  AdjustLeaveBalanceRequestSchema,
  AssignSubstitutionRequestSchema,
  CancelLeaveRequestSchema,
  CreateLeaveRequestSchema,
  DecideLeaveRequestSchema,
  LeavePreviewRequestSchema,
  MarkNotificationsReadSchema,
  PeerRespondRequestSchema,
  UpsertLeavePoliciesRequestSchema,
  enumerateDateKeys,
  getTodayDateKeyInTimeZone,
  type EnvConfig,
} from '@chronosai/shared-types';
import {
  CalendarDayException,
  Course,
  Cohort,
  Educator,
  Institution,
  LeaveAttachment,
  LeavePolicyConfig,
  LeaveRequest,
  Notification,
  SubstitutionAssignment,
  Timetable,
  User,
  Venue,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { invalidateTenantCalendarCache } from '../services/calendarCacheService.js';
import {
  adjustEducatorBalance,
  commitPendingToUsed,
  ensureDefaultLeavePolicies,
  ensureEducatorLeaveBalances,
  getInstitutionLeaveSettings,
  refundUsedBalance,
  releasePendingBalance,
  reservePendingBalance,
} from '../services/leavePolicyService.js';
import { previewLeaveApplication } from '../services/leaveRulesEngine.js';
import { dispatchNotification } from '../services/notificationService.js';
import { createLeaveStorageProvider } from '../services/storageService.js';
import {
  assignSubstituteToAssignment,
  rankSubstitutionCandidates,
  unassignSubstitution,
} from '../services/substitutionService.js';
import { getIsoWeekday, parseDateKeyToUtcDate } from '../utils/dateKeys.js';
import { recordAuditLog } from '../utils/auditLogger.js';

function problem(
  res: Response,
  status: number,
  title: string,
  detail: string,
  extra?: Record<string, unknown>
) {
  return res.status(status).json({
    type: `https://chronosai.internal/errors/${status}`,
    title,
    status,
    detail,
    ...extra,
  });
}

export function createLeaveController(config: EnvConfig) {
  const storage = createLeaveStorageProvider(config);

  async function listPolicies(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const includeInactive = req.query.includeInactive === 'true';
    const [policies, leaveSettings] = await Promise.all([
      ensureDefaultLeavePolicies(user.institutionId, includeInactive),
      getInstitutionLeaveSettings(user.institutionId),
    ]);
    res.status(200).json({
      policies: policies.map((p) => ({ ...p, id: p._id.toString(), _id: undefined })),
      leaveSettings,
    });
  }

  async function upsertPolicies(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const parsed = UpsertLeavePoliciesRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid leave policy payload', {
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const codes = new Set<string>();
    for (const p of parsed.data.policies) {
      if (codes.has(p.code)) {
        problem(res, 422, 'Duplicate Code', `Duplicate leave policy code '${p.code}'.`);
        return;
      }
      codes.add(p.code);
    }

    const result = await TenantContext.run(user.institutionId, async () => {
      const instObjId = new Types.ObjectId(user.institutionId);
      if (parsed.data.leaveSettings) {
        await Institution.updateOne(
          { _id: instObjId },
          { $set: { leaveSettings: parsed.data.leaveSettings } }
        );
      }

      const upserted = [];
      for (const p of parsed.data.policies) {
        const doc = await LeavePolicyConfig.findOneAndUpdate(
          { institutionId: instObjId, code: p.code },
          {
            $set: {
              ...p,
              institutionId: instObjId,
            },
          },
          { upsert: true, returnDocument: 'after' }
        ).lean();
        upserted.push({ ...doc, id: doc._id.toString(), _id: undefined });
      }

      await recordAuditLog({
        institutionId: user.institutionId,
        userId: user.userId,
        action: 'LEAVE_POLICY_SAVED',
        resourceType: 'LeavePolicyConfig',
        diff: { count: upserted.length, codes: Array.from(codes) },
        req,
      });

      return {
        policies: upserted,
        leaveSettings: await getInstitutionLeaveSettings(user.institutionId),
      };
    });

    res.status(200).json(result);
  }

  async function getMyBalances(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !Types.ObjectId.isValid(user.educatorId)) {
      problem(res, 403, 'Educator Profile Not Linked', 'No educator profile is associated with this account.');
      return;
    }
    const yrId = typeof req.query.academicYearId === 'string' ? req.query.academicYearId : undefined;
    const data = await ensureEducatorLeaveBalances(user.institutionId, user.educatorId, yrId);
    res.status(200).json({ data });
  }

  async function adjustBalance(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const educatorId = String(req.params.educatorId || '');
    if (!Types.ObjectId.isValid(educatorId)) {
      problem(res, 400, 'Invalid Educator ID', 'educatorId parameter is invalid.');
      return;
    }
    const parsed = AdjustLeaveBalanceRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid adjustment payload');
      return;
    }

    try {
      const updated = await adjustEducatorBalance({
        institutionId: user.institutionId,
        actorUserId: user.userId,
        educatorId,
        academicYearId: parsed.data.academicYearId,
        leaveCode: parsed.data.leaveCode,
        adjustmentDelta: parsed.data.adjustmentDelta,
        reason: parsed.data.reason,
      });
      res.status(200).json({ balance: updated });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Balance Adjustment Failed', err?.message || 'Error adjusting balance');
    }
  }

  async function previewMyLeave(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !Types.ObjectId.isValid(user.educatorId)) {
      problem(res, 403, 'Educator Profile Not Linked', 'No educator profile is associated with this account.');
      return;
    }
    const parsed = LeavePreviewRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid leave preview payload', {
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    try {
      const preview = await previewLeaveApplication({
        institutionId: user.institutionId,
        educatorId: user.educatorId,
        applicantUserId: user.userId,
        applicantRole: user.role,
        input: parsed.data,
        redisUrl: config.REDIS_URL,
      });
      res.status(200).json({ preview });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Leave Preview Error', err?.message || 'Failed to compute leave preview');
    }
  }

  async function uploadAttachment(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!req.file || !req.file.buffer) {
      problem(res, 400, 'Missing File', 'Upload a supporting PDF, JPG, PNG, or WEBP file (max 5MB).');
      return;
    }

    try {
      const stored = await storage.putObject({
        institutionId: user.institutionId,
        originalName: req.file.originalname,
        buffer: req.file.buffer,
      });

      await TenantContext.run(user.institutionId, async () => {
        await LeaveAttachment.create({
          institutionId: new Types.ObjectId(user.institutionId),
          attachmentId: stored.attachmentId,
          uploadedByUserId: new Types.ObjectId(user.userId),
          educatorId: user.educatorId ? new Types.ObjectId(user.educatorId) : undefined,
          fileName: stored.fileName,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
          storageKey: stored.storageKey,
        });
      });

      res.status(201).json({
        attachment: {
          attachmentId: stored.attachmentId,
          fileName: stored.fileName,
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
        },
      });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Upload Failed', err?.message || 'Could not store attachment.');
    }
  }

  async function downloadAttachment(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const attachmentId = String(req.params.attachmentId || '').trim();
    if (!attachmentId) {
      problem(res, 400, 'Invalid Attachment ID', 'attachmentId is required.');
      return;
    }

    const result = await TenantContext.run(user.institutionId, async () => {
      const att = await LeaveAttachment.findOne({ attachmentId }).lean();
      if (!att) return { status: 404 as const };

      const isOwner = att.uploadedByUserId.toString() === user.userId;
      const isAdmin = user.role === 'ADMIN';
      let isDeptHod = false;

      if (user.role === 'HOD' && user.departmentId) {
        if (att.educatorId) {
          const ed = await Educator.findById(att.educatorId).select('departmentId').lean();
          isDeptHod = ed?.departmentId?.toString() === user.departmentId;
        }
      }

      if (!isOwner && !isAdmin && !isDeptHod) {
        return { status: 403 as const };
      }

      const buf = await storage.getObjectBuffer(att.storageKey);
      return { status: 200 as const, att, buf };
    });

    if (result.status === 404) {
      problem(res, 404, 'Attachment Not Found', 'The requested attachment does not exist.');
      return;
    }
    if (result.status === 403) {
      problem(res, 403, 'Forbidden', 'You are not authorized to access this supporting document.');
      return;
    }

    res.setHeader('Content-Type', result.att.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${result.att.fileName.replace(/"/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(result.buf);
  }

  async function submitMyLeave(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !Types.ObjectId.isValid(user.educatorId)) {
      problem(res, 403, 'Educator Profile Not Linked', 'No educator profile is associated with this account.');
      return;
    }
    const parsed = CreateLeaveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid leave submission payload', {
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const idempotencyKey =
      parsed.data.idempotencyKey ||
      (typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'].trim() : undefined);

    if (idempotencyKey) {
      const existingIdem = await TenantContext.run(user.institutionId, async () =>
        LeaveRequest.findOne({
          institutionId: new Types.ObjectId(user.institutionId),
          submittedByUserId: new Types.ObjectId(user.userId),
          idempotencyKey,
        }).lean()
      );
      if (existingIdem) {
        res.status(200).json({ request: { ...existingIdem, id: existingIdem._id.toString() }, deduplicated: true });
        return;
      }
    }

    try {
      const outcome = await TenantContext.run(user.institutionId, async () => {
        const preview = await previewLeaveApplication({
          institutionId: user.institutionId,
          educatorId: user.educatorId!,
          applicantUserId: user.userId,
          applicantRole: user.role,
          input: parsed.data,
          redisUrl: config.REDIS_URL,
        });

        if (!preview.valid) {
          const hasOverlap = preview.validationErrors.some((m) => m.includes('Overlaps') || m.includes('already covered'));
          throw Object.assign(new Error(preview.validationErrors[0] || 'Leave validation failed.'), {
            status: hasOverlap ? 409 : 422,
            errors: preview.validationErrors,
          });
        }

        const uniqueAttachmentIds = Array.from(new Set(parsed.data.attachmentIds || []));
        if (preview.requiresDocument && uniqueAttachmentIds.length === 0) {
          throw Object.assign(
            new Error(`Supporting document is required for ${preview.policy.name} (${preview.policy.code}).`),
            { status: 422 }
          );
        }

        const attachedDocs = uniqueAttachmentIds.length
          ? await LeaveAttachment.find({
              institutionId: new Types.ObjectId(user.institutionId),
              uploadedByUserId: new Types.ObjectId(user.userId),
              attachmentId: { $in: uniqueAttachmentIds },
            }).lean()
          : [];
        if (attachedDocs.length !== uniqueAttachmentIds.length) {
          throw Object.assign(new Error('One or more attachmentIds are invalid or do not belong to you.'), {
            status: 403,
          });
        }

        const settings = await getInstitutionLeaveSettings(user.institutionId);
        const educator = await Educator.findById(user.educatorId).select('departmentId name').lean();
        if (!educator) {
          throw Object.assign(new Error('Educator profile missing.'), { status: 404 });
        }

        await reservePendingBalance({
          institutionId: user.institutionId,
          academicYearId: preview.academicYearId,
          educatorId: user.educatorId!,
          leaveCode: preview.policy.code,
          days: preview.countedDays,
          isUncapped: preview.policy.isUncapped,
        });

        const hasPeer = Boolean(parsed.data.proposedSubstituteEducatorId && preview.peerValidation?.eligible);
        const peerRequired = Boolean(hasPeer && settings.peerAcceptanceRequired);
        const initialRole = preview.approvalChainPreview[0] || 'HOD';
        const initialStatus = peerRequired
          ? 'PENDING_PEER'
          : initialRole === 'ADMIN'
            ? 'PENDING_ADMIN'
            : 'PENDING_HOD';

        let created;
        try {
          created = await LeaveRequest.create({
            institutionId: new Types.ObjectId(user.institutionId),
            academicYearId: new Types.ObjectId(preview.academicYearId),
            termId: preview.termId ? new Types.ObjectId(preview.termId) : undefined,
            educatorId: new Types.ObjectId(user.educatorId!),
            departmentId: educator.departmentId,
            submittedByUserId: new Types.ObjectId(user.userId),
            leaveCode: preview.policy.code,
            policyId: new Types.ObjectId(preview.policy.id),
            fromDateKey: parsed.data.fromDateKey,
            toDateKey: parsed.data.toDateKey,
            startDate: parseDateKeyToUtcDate(parsed.data.fromDateKey),
            endDate: parseDateKeyToUtcDate(parsed.data.toDateKey),
            durationMode: parsed.data.durationMode,
            halfDaySession: parsed.data.halfDaySession,
            periodSelections: parsed.data.periodSelections,
            dayBreakdown: preview.dayBreakdown,
            countedDays: preview.countedDays,
            reason: parsed.data.reason,
            contactDuringLeave: parsed.data.contactDuringLeave,
            attachments: attachedDocs.map((a) => ({
              attachmentId: a.attachmentId,
              fileName: a.fileName,
              mimeType: a.mimeType,
              sizeBytes: a.sizeBytes,
              storageKey: a.storageKey,
              uploadedAt: a.createdAt,
            })),
            proposedSubstituteEducatorId: parsed.data.proposedSubstituteEducatorId
              ? new Types.ObjectId(parsed.data.proposedSubstituteEducatorId)
              : undefined,
            peerAcceptanceStatus: hasPeer ? 'PENDING_PEER' : 'NOT_APPLICABLE',
            status: initialStatus,
            currentApproverRole: initialRole,
            fallbackApproverUserId: preview.fallbackApproverUserId
              ? new Types.ObjectId(preview.fallbackApproverUserId)
              : undefined,
            impactedSessionCount: preview.impactedSessions.length,
            coveredSessionCount: 0,
            idempotencyKey,
          });
        } catch (err) {
          // Roll back reserved balance on failure
          await releasePendingBalance({
            institutionId: user.institutionId,
            academicYearId: preview.academicYearId,
            educatorId: user.educatorId!,
            leaveCode: preview.policy.code,
            days: preview.countedDays,
          });
          throw err;
        }

        if (attachedDocs.length > 0) {
          await LeaveAttachment.updateMany(
            { _id: { $in: attachedDocs.map((a) => a._id) } },
            { $set: { linkedLeaveRequestId: created._id } }
          );
        }

        // Notify peer colleague if suggested (strictly dates/periods only — NEVER leave type or reason!)
        if (hasPeer && parsed.data.proposedSubstituteEducatorId) {
          const peerUser = await User.findOne({
            institutionId: new Types.ObjectId(user.institutionId),
            educatorId: new Types.ObjectId(parsed.data.proposedSubstituteEducatorId),
            status: 'ACTIVE',
          })
            .select('_id')
            .lean();
          if (peerUser) {
            await dispatchNotification(
              {
                institutionId: user.institutionId,
                recipientUserId: peerUser._id.toString(),
                educatorId: parsed.data.proposedSubstituteEducatorId,
                type: 'PEER_SUB_REQUEST',
                title: 'Coverage Request from Colleague',
                body: `${educator.name} requested class coverage for ${parsed.data.fromDateKey}${parsed.data.toDateKey !== parsed.data.fromDateKey ? ` to ${parsed.data.toDateKey}` : ''} (${preview.impactedSessions.length} session(s)).`,
                deepLink: '/app/teacher?tab=leave',
                metadata: { leaveRequestId: created._id.toString() },
              },
              config
            );
          }
        }

        // Notify approver queue (HOD or ADMIN) immediately — peer step is non-blocking!
        const approverFilter: Record<string, any> = {
          institutionId: new Types.ObjectId(user.institutionId),
          status: 'ACTIVE',
          _id: { $ne: new Types.ObjectId(user.userId) },
        };
        if (preview.fallbackApproverUserId) {
          approverFilter._id = new Types.ObjectId(preview.fallbackApproverUserId);
        } else if (initialRole === 'HOD') {
          approverFilter.role = 'HOD';
          approverFilter.departmentId = educator.departmentId;
        } else {
          approverFilter.role = 'ADMIN';
        }
        const approvers = await User.find(approverFilter).select('_id').lean();
        await Promise.all(
          approvers.map((ap) =>
            dispatchNotification(
              {
                institutionId: user.institutionId,
                recipientUserId: ap._id.toString(),
                type: 'LEAVE_SUBMITTED',
                title: `New Leave Request (${preview.policy.code})`,
                body: `${educator.name} applied for ${preview.countedDays} day(s) (${parsed.data.fromDateKey} to ${parsed.data.toDateKey}).`,
                deepLink: '/app/leaves',
                metadata: { leaveRequestId: created._id.toString() },
              },
              config
            )
          )
        );

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user.userId,
          action: 'LEAVE_REQUEST_SUBMITTED',
          resourceType: 'LeaveRequest',
          resourceId: created._id.toString(),
          diff: {
            leaveCode: created.leaveCode,
            fromDateKey: created.fromDateKey,
            toDateKey: created.toDateKey,
            countedDays: created.countedDays,
            status: created.status,
          },
          req,
        });

        return created.toObject();
      });

      res.status(201).json({ request: { ...outcome, id: outcome._id.toString() } });
    } catch (err: any) {
      problem(
        res,
        err?.status || 500,
        'Leave Submission Failed',
        err?.message || 'Unable to submit leave request.',
        err?.errors ? { validationErrors: err.errors } : undefined
      );
    }
  }

  async function listMyRequests(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !Types.ObjectId.isValid(user.educatorId)) {
      problem(res, 403, 'Educator Profile Not Linked', 'No educator profile is associated with this account.');
      return;
    }

    const items = await TenantContext.run(user.institutionId, async () => {
      const filter: Record<string, any> = {
        institutionId: new Types.ObjectId(user.institutionId),
        educatorId: new Types.ObjectId(user.educatorId!),
      };
      if (typeof req.query.status === 'string' && req.query.status.trim()) {
        filter.status = req.query.status.trim().toUpperCase();
      }
      const docs = await LeaveRequest.find(filter).sort({ createdAt: -1 }).lean();
      const subs = await SubstitutionAssignment.find({
        institutionId: new Types.ObjectId(user.institutionId),
        leaveRequestId: { $in: docs.map((d) => d._id) },
      })
        .populate('substituteEducatorId', 'name employeeCode')
        .populate('courseId', 'code name')
        .populate('cohortId', 'code')
        .lean();

      const subsByReq = new Map<string, any[]>();
      for (const s of subs) {
        const key = s.leaveRequestId.toString();
        const arr = subsByReq.get(key) || [];
        arr.push({
          id: s._id.toString(),
          dateKey: s.dateKey,
          period: s.period,
          duration: s.sessionDuration,
          status: s.status,
          courseCode: (s.courseId as any)?.code,
          cohortCode: (s.cohortId as any)?.code,
          substituteName: (s.substituteEducatorId as any)?.name,
        });
        subsByReq.set(key, arr);
      }

      return docs.map((d) => ({
        ...d,
        id: d._id.toString(),
        substitutions: subsByReq.get(d._id.toString()) || [],
      }));
    });

    res.status(200).json({ requests: items });
  }

  async function cancelMyRequest(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const requestId = String(req.params.id || '');
    if (!Types.ObjectId.isValid(requestId)) {
      problem(res, 400, 'Invalid Request ID', 'Leave request ID is invalid.');
      return;
    }
    const parsed = CancelLeaveRequestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid cancellation payload');
      return;
    }

    try {
      const updated = await TenantContext.run(user.institutionId, async () => {
        const doc = await LeaveRequest.findOne({
          _id: new Types.ObjectId(requestId),
          institutionId: new Types.ObjectId(user.institutionId),
        });
        if (!doc) {
          throw Object.assign(new Error('Leave request not found.'), { status: 404 });
        }

        const isOwner = doc.educatorId.toString() === user.educatorId || doc.submittedByUserId.toString() === user.userId;
        if (!isOwner && user.role !== 'ADMIN') {
          throw Object.assign(new Error('Only the applicant or an Administrator can cancel this request.'), {
            status: 403,
          });
        }

        if (['REJECTED', 'CANCELLED', 'WITHDRAWN'].includes(doc.status)) {
          throw Object.assign(new Error(`Leave request is already '${doc.status}'.`), { status: 409 });
        }

        if (doc.status.startsWith('PENDING')) {
          await releasePendingBalance({
            institutionId: user.institutionId,
            academicYearId: doc.academicYearId.toString(),
            educatorId: doc.educatorId.toString(),
            leaveCode: doc.leaveCode,
            days: doc.countedDays,
          });
          doc.status = 'WITHDRAWN';
          doc.cancelledAt = new Date();
          doc.cancelledByUserId = new Types.ObjectId(user.userId);
          doc.cancellationReason = parsed.data.reason || 'Withdrawn before approval';
          await doc.save();
        } else if (doc.status === 'APPROVED') {
          const inst = await Institution.findById(user.institutionId).select('timezone').lean();
          const todayKey = getTodayDateKeyInTimeZone(inst?.timezone || 'Asia/Kolkata');
          const returnFromKey = parsed.data.returnDateKey || doc.fromDateKey;

          if (!parsed.data.returnDateKey && doc.endDate < parseDateKeyToUtcDate(todayKey) && user.role !== 'ADMIN') {
            throw Object.assign(
              new Error('Past completed leave cannot be self-cancelled; ask an Administrator.'),
              { status: 403 }
            );
          }

          // Calculate refunded days from dayBreakdown where dateKey >= returnFromKey
          const refundDaysRaw = (doc.dayBreakdown || [])
            .filter((b) => b.dateKey >= returnFromKey)
            .reduce((acc, b) => acc + b.countedWeight, 0);
          const refundDays = Math.min(doc.countedDays, Math.round(refundDaysRaw * 100) / 100);

          if (refundDays > 0) {
            await refundUsedBalance({
              institutionId: user.institutionId,
              academicYearId: doc.academicYearId.toString(),
              educatorId: doc.educatorId.toString(),
              leaveCode: doc.leaveCode,
              days: refundDays,
            });
          }

          // Cancel future SubstitutionAssignments & remove their CalendarDayExceptions
          const impactedSubs = await SubstitutionAssignment.find({
            institutionId: doc.institutionId,
            leaveRequestId: doc._id,
            dateKey: { $gte: returnFromKey },
            status: { $ne: 'CANCELLED' },
          });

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

          if (returnFromKey <= doc.fromDateKey || refundDays >= doc.countedDays - 0.01) {
            doc.status = 'CANCELLED';
          } else {
            doc.countedDays = Math.max(0, Math.round((doc.countedDays - refundDays) * 100) / 100);
          }
          doc.cancelledAt = new Date();
          doc.cancelledByUserId = new Types.ObjectId(user.userId);
          doc.cancellationReason = parsed.data.reason || 'Cancelled by teacher';
          await doc.save();

          await invalidateTenantCalendarCache(user.institutionId, config.REDIS_URL);

          if (notifySubIds.length > 0) {
            const subUsers = await User.find({
              institutionId: doc.institutionId,
              educatorId: { $in: notifySubIds.map((id) => new Types.ObjectId(id)) },
              status: 'ACTIVE',
            })
              .select('_id educatorId')
              .lean();
            await Promise.all(
              subUsers.map((su) =>
                dispatchNotification(
                  {
                    institutionId: user.institutionId,
                    recipientUserId: su._id.toString(),
                    educatorId: su.educatorId?.toString(),
                    type: 'SUBSTITUTION_CANCELLED',
                    title: 'Substitution Cancelled',
                    body: `Leave from ${returnFromKey} onward was cancelled; your coverage duty has been released.`,
                    deepLink: '/app/teacher?tab=timetable',
                  },
                  config
                )
              )
            );
          }
        }

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user.userId,
          action: 'LEAVE_REQUEST_CANCELLED',
          resourceType: 'LeaveRequest',
          resourceId: doc._id.toString(),
          diff: { status: doc.status, reason: doc.cancellationReason },
          req,
        });

        return doc.toObject();
      });

      res.status(200).json({ request: { ...updated, id: updated._id.toString() } });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Cancellation Failed', err?.message || 'Unable to cancel leave request.');
    }
  }

  // Strictly redacted peer view: exposes ONLY dates, periods, courses & applicant name (NEVER leaveCode or reason)
  async function listPeerRequests(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !Types.ObjectId.isValid(user.educatorId)) {
      res.status(200).json({ requests: [] });
      return;
    }

    const items = await TenantContext.run(user.institutionId, async () => {
      const reqs = await LeaveRequest.find({
        institutionId: new Types.ObjectId(user.institutionId),
        proposedSubstituteEducatorId: new Types.ObjectId(user.educatorId!),
        status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN'] },
      })
        .populate('educatorId', 'name employeeCode')
        .sort({ createdAt: -1 })
        .lean();

      const inst = await Institution.findById(user.institutionId).select('leaveSettings').lean();
      const timetable = await Timetable.findOne({ status: 'PUBLISHED' }).sort({ publishedAt: -1 }).lean();
      const courses = await Course.find({}).select('code name').lean();
      const courseById = new Map(courses.map((c) => [c._id.toString(), c]));
      const baseSessions = Array.isArray(timetable?.sessions) ? timetable.sessions : [];

      return reqs.map((r) => {
        const applicantId = (r.educatorId as any)?._id?.toString() || r.educatorId.toString();
        const impactedPeriods: Array<{ dateKey: string; period: number; duration: number; courseCode: string }> = [];
        for (const dk of enumerateDateKeys(r.fromDateKey, r.toDateKey)) {
          const dayNum = getIsoWeekday(dk);
          for (const bs of baseSessions) {
            if (bs.educatorId?.toString() !== applicantId) continue;
            if ((bs.day ?? bs.dayOfWeek) !== dayNum) continue;
            impactedPeriods.push({
              dateKey: dk,
              period: bs.slot ?? bs.startSlotIndex ?? 0,
              duration: bs.duration ?? bs.durationSlots ?? 1,
              courseCode: courseById.get(bs.courseId?.toString())?.code || 'CLASS',
            });
          }
        }

        return {
          id: r._id.toString(),
          applicantName: (r.educatorId as any)?.name || 'Faculty Colleague',
          applicantCode: (r.educatorId as any)?.employeeCode || '',
          fromDateKey: r.fromDateKey,
          toDateKey: r.toDateKey,
          durationMode: r.durationMode,
          halfDaySession: r.halfDaySession,
          periodSelections: r.periodSelections,
          peerAcceptanceStatus: r.peerAcceptanceStatus,
          status: r.status,
          impactedPeriods,
          createdAt: r.createdAt,
          // Strictly redacted: NEVER expose leaveCode, policy name, reason, or attachments
          isAdvisoryOnly: !(inst?.leaveSettings?.peerAcceptanceRequired),
        };
      });
    });

    res.status(200).json({ requests: items });
  }

  async function respondPeerRequest(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const requestId = String(req.params.id || '');
    if (!Types.ObjectId.isValid(requestId) || !user.educatorId) {
      problem(res, 400, 'Invalid Request', 'Valid requestId and educator profile required.');
      return;
    }
    const parsed = PeerRespondRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid response');
      return;
    }

    try {
      const updated = await TenantContext.run(user.institutionId, async () => {
        const doc = await LeaveRequest.findOne({
          _id: new Types.ObjectId(requestId),
          institutionId: new Types.ObjectId(user.institutionId),
        });
        if (!doc) {
          throw Object.assign(new Error('Leave request not found.'), { status: 404 });
        }
        if (doc.proposedSubstituteEducatorId?.toString() !== user.educatorId) {
          throw Object.assign(new Error('You are not the proposed peer substitute for this request.'), {
            status: 403,
          });
        }
        if (['APPROVED', 'REJECTED', 'CANCELLED', 'WITHDRAWN'].includes(doc.status)) {
          throw Object.assign(new Error(`Cannot respond; leave is already '${doc.status}'.`), { status: 409 });
        }

        const accepted = parsed.data.decision === 'ACCEPT';
        doc.peerAcceptanceStatus = accepted ? 'ACCEPTED' : 'DECLINED';
        doc.peerRespondedAt = new Date();
        doc.peerNote = parsed.data.note;
        if (!accepted) {
          // Clear suggestion on decline so HOD/re-ranking uses best eligible candidate without blocking
          doc.proposedSubstituteEducatorId = undefined;
        }
        if (doc.status === 'PENDING_PEER') {
          doc.status = doc.currentApproverRole === 'ADMIN' ? 'PENDING_ADMIN' : 'PENDING_HOD';
        }
        await doc.save();

        await dispatchNotification(
          {
            institutionId: user.institutionId,
            recipientUserId: doc.submittedByUserId.toString(),
            type: 'PEER_SUB_RESPONSE',
            title: accepted ? 'Peer Accepted Coverage' : 'Peer Declined Coverage',
            body: accepted
              ? `Your suggested colleague accepted substitute coverage for ${doc.fromDateKey}.`
              : `Your suggested colleague declined coverage for ${doc.fromDateKey}; HOD will select another substitute.`,
            deepLink: '/app/teacher?tab=leave',
            metadata: { leaveRequestId: doc._id.toString() },
          },
          config
        );

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user.userId,
          action: 'LEAVE_PEER_RESPONDED',
          resourceType: 'LeaveRequest',
          resourceId: doc._id.toString(),
          diff: { decision: parsed.data.decision, nextStatus: doc.status },
          req,
        });

        return doc.toObject();
      });

      res.status(200).json({ request: { ...updated, id: updated._id.toString() } });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Peer Response Failed', err?.message || 'Unable to respond.');
    }
  }

  async function listApprovalQueue(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const queue = await TenantContext.run(user.institutionId, async () => {
      const filter: Record<string, any> = {
        institutionId: new Types.ObjectId(user.institutionId),
      };
      if (user.role === 'HOD') {
        if (!user.departmentId) {
          filter.fallbackApproverUserId = new Types.ObjectId(user.userId);
        } else {
          filter.$or = [
            {
              departmentId: new Types.ObjectId(user.departmentId),
              submittedByUserId: { $ne: new Types.ObjectId(user.userId) },
            },
            { fallbackApproverUserId: new Types.ObjectId(user.userId) },
          ];
        }
      } else if (typeof req.query.departmentId === 'string' && Types.ObjectId.isValid(req.query.departmentId)) {
        filter.departmentId = new Types.ObjectId(req.query.departmentId);
      }

      const statusParam = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : 'PENDING';
      if (statusParam === 'PENDING') {
        filter.status =
          user.role === 'HOD'
            ? { $in: ['PENDING_HOD', 'PENDING_PEER'] }
            : { $in: ['PENDING_ADMIN', 'PENDING_HOD', 'PENDING_PEER'] };
      } else if (statusParam !== 'ALL') {
        filter.status = statusParam;
      }

      const reqs = await LeaveRequest.find(filter)
        .populate('educatorId', 'name employeeCode departmentId')
        .populate('proposedSubstituteEducatorId', 'name employeeCode')
        .sort({ fromDateKey: 1, createdAt: -1 })
        .lean();

      const subs = await SubstitutionAssignment.find({
        institutionId: new Types.ObjectId(user.institutionId),
        leaveRequestId: { $in: reqs.map((r) => r._id) },
      })
        .populate('substituteEducatorId', 'name employeeCode')
        .populate('courseId', 'code name')
        .populate('cohortId', 'code name')
        .populate('venueId', 'code name')
        .lean();

      const subsByReq = new Map<string, any[]>();
      for (const s of subs) {
        const k = s.leaveRequestId.toString();
        const arr = subsByReq.get(k) || [];
        arr.push({
          id: s._id.toString(),
          dateKey: s.dateKey,
          day: s.day,
          period: s.period,
          sessionDuration: s.sessionDuration,
          sessionType: s.sessionType,
          status: s.status,
          courseId: (s.courseId as any)?._id?.toString() || s.courseId?.toString(),
          courseCode: (s.courseId as any)?.code || 'COURSE',
          cohortId: (s.cohortId as any)?._id?.toString() || s.cohortId?.toString(),
          cohortCode: (s.cohortId as any)?.code || 'SEC',
          venueCode: (s.venueId as any)?.code || 'RM',
          substituteEducatorId: (s.substituteEducatorId as any)?._id?.toString(),
          substituteName: (s.substituteEducatorId as any)?.name,
        });
        subsByReq.set(k, arr);
      }

      // Also attach impacted slot list for PENDING requests (so HOD can assign substitutes right on Approve!)
      const timetable = await Timetable.findOne({ status: 'PUBLISHED' }).sort({ publishedAt: -1 }).lean();
      const [courses, cohorts, venues, settings] = await Promise.all([
        Course.find({}).select('code name').lean(),
        Cohort.find({}).select('code').lean(),
        Venue.find({}).select('code').lean(),
        getInstitutionLeaveSettings(user.institutionId),
      ]);
      const courseMap = new Map(courses.map((c) => [c._id.toString(), c]));
      const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));
      const venueMap = new Map(venues.map((v) => [v._id.toString(), v]));

      return reqs.map((r) => {
        const reqSubs = subsByReq.get(r._id.toString()) || [];
        const isSelfRequest =
          r.submittedByUserId.toString() === user.userId || r.educatorId?._id?.toString() === user.educatorId;
        return {
          ...r,
          id: r._id.toString(),
          educatorName: (r.educatorId as any)?.name || 'Faculty',
          employeeCode: (r.educatorId as any)?.employeeCode || '',
          proposedSubstituteName: (r.proposedSubstituteEducatorId as any)?.name,
          isSelfRequest,
          canDecide:
            !isSelfRequest &&
            ((user.role === 'HOD' && ['PENDING_HOD', 'PENDING_PEER'].includes(r.status)) ||
              (user.role === 'ADMIN' && ['PENDING_ADMIN', 'PENDING_HOD', 'PENDING_PEER'].includes(r.status))),
          substitutions: reqSubs,
          impactedSessionsPreview:
            reqSubs.length > 0
              ? reqSubs
              : (r.dayBreakdown || [])
                  .filter((d) => d.impactSlotCount > 0)
                  .flatMap((d) => {
                    const dayNum = getIsoWeekday(d.dateKey);
                    const edIdStr = (r.educatorId as any)?._id?.toString() || r.educatorId.toString();
                    return (timetable?.sessions || [])
                      .filter((bs: any) => bs.educatorId?.toString() === edIdStr && (bs.day ?? bs.dayOfWeek) === dayNum)
                      .map((bs: any) => ({
                        dateKey: d.dateKey,
                        sessionId: bs._id?.toString(),
                        period: bs.slot ?? bs.startSlotIndex ?? 0,
                        sessionDuration: bs.duration ?? bs.durationSlots ?? 1,
                        sessionType: bs.sessionType || 'LECTURE',
                        courseId: bs.courseId?.toString(),
                        courseCode: courseMap.get(bs.courseId?.toString())?.code || '',
                        cohortId: bs.cohortId?.toString(),
                        cohortCode: cohortMap.get(bs.cohortId?.toString())?.code || '',
                        venueCode: venueMap.get(bs.venueId?.toString())?.code || '',
                        departmentId: r.departmentId.toString(),
                        leaveEducatorId: edIdStr,
                      }));
                  }),
          settingsRequireSubBeforeApprove: settings.requireSubstituteBeforeApproval,
        };
      });
    });

    res.status(200).json({ queue });
  }

  async function decideLeave(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const requestId = String(req.params.id || '');
    if (!Types.ObjectId.isValid(requestId)) {
      problem(res, 400, 'Invalid Request ID', 'Leave request ID is invalid.');
      return;
    }
    const parsed = DecideLeaveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid approval payload');
      return;
    }

    try {
      const updated = await TenantContext.run(user.institutionId, async () => {
        const doc = await LeaveRequest.findOne({
          _id: new Types.ObjectId(requestId),
          institutionId: new Types.ObjectId(user.institutionId),
        });
        if (!doc) {
          throw Object.assign(new Error('Leave request not found.'), { status: 404 });
        }

        // Strict self-approval prohibition across ALL roles including ADMIN & fallback guard
        if (
          doc.submittedByUserId.toString() === user.userId ||
          (user.educatorId && doc.educatorId.toString() === user.educatorId)
        ) {
          throw Object.assign(
            new Error('Self-approval is strictly prohibited. Another authorized approver or fallback admin must decide.'),
            { status: 403 }
          );
        }

        const isDesignatedFallback =
          doc.fallbackApproverUserId && doc.fallbackApproverUserId.toString() === user.userId;

        if (user.role === 'HOD' && !isDesignatedFallback) {
          if (!user.departmentId || doc.departmentId.toString() !== user.departmentId) {
            throw Object.assign(
              new Error('HOD cannot approve or reject requests outside their designated department.'),
              { status: 403 }
            );
          }
          if (!['PENDING_HOD', 'PENDING_PEER'].includes(doc.status)) {
            throw Object.assign(
              new Error(`Request status '${doc.status}' cannot be decided at HOD tier.`),
              { status: 409 }
            );
          }
        } else if (user.role === 'ADMIN' || isDesignatedFallback) {
          if (!['PENDING_ADMIN', 'PENDING_HOD', 'PENDING_PEER'].includes(doc.status)) {
            throw Object.assign(
              new Error(`Request status '${doc.status}' is already finalized.`),
              { status: 409 }
            );
          }
        } else {
          throw Object.assign(new Error('Insufficient permissions to decide leave requests.'), { status: 403 });
        }

        const settings = await getInstitutionLeaveSettings(user.institutionId);
        const policy = await LeavePolicyConfig.findById(doc.policyId).lean();
        const threshold =
          typeof policy?.multiTierThresholdDaysOverride === 'number'
            ? policy.multiTierThresholdDaysOverride
            : settings.multiTierThresholdDays ?? 5;

        doc.approvals.push({
          stepRole: user.role === 'HOD' ? 'HOD' : 'ADMIN',
          decision: parsed.data.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
          decidedByUserId: new Types.ObjectId(user.userId),
          decidedAt: new Date(),
          remarks: parsed.data.remarks,
        });

        if (parsed.data.decision === 'REJECT') {
          await releasePendingBalance({
            institutionId: user.institutionId,
            academicYearId: doc.academicYearId.toString(),
            educatorId: doc.educatorId.toString(),
            leaveCode: doc.leaveCode,
            days: doc.countedDays,
          });
          doc.status = 'REJECTED';
          await doc.save();

          await dispatchNotification(
            {
              institutionId: user.institutionId,
              recipientUserId: doc.submittedByUserId.toString(),
              educatorId: doc.educatorId.toString(),
              type: 'LEAVE_REJECTED',
              title: `Leave Request Rejected (${doc.leaveCode})`,
              body: parsed.data.remarks
                ? `Your ${doc.fromDateKey} leave request was declined: ${parsed.data.remarks}`
                : `Your ${doc.fromDateKey} leave request was declined.`,
              deepLink: '/app/teacher?tab=leave',
              metadata: { leaveRequestId: doc._id.toString() },
            },
            config
          );

          await recordAuditLog({
            institutionId: user.institutionId,
            userId: user.userId,
            action: 'LEAVE_REQUEST_REJECTED',
            resourceType: 'LeaveRequest',
            resourceId: doc._id.toString(),
            diff: { remarks: parsed.data.remarks },
            req,
          });
          return doc.toObject();
        }

        // APPROVE path: check if multi-tier ADMIN escalation is needed after HOD step
        const needsAdminStep =
          user.role === 'HOD' &&
          !isDesignatedFallback &&
          (doc.countedDays > threshold || (policy?.approvalChain || []).includes('ADMIN'));

        if (needsAdminStep) {
          doc.status = 'PENDING_ADMIN';
          doc.currentApproverRole = 'ADMIN';
          await doc.save();

          const admins = await User.find({
            institutionId: doc.institutionId,
            role: 'ADMIN',
            status: 'ACTIVE',
            _id: { $ne: doc.submittedByUserId },
          })
            .select('_id')
            .lean();
          await Promise.all(
            admins.map((ad) =>
              dispatchNotification(
                {
                  institutionId: user.institutionId,
                  recipientUserId: ad._id.toString(),
                  type: 'LEAVE_SUBMITTED',
                  title: `Escalated Leave Approval Required (${doc.leaveCode})`,
                  body: `HOD endorsed ${doc.countedDays}-day ${doc.leaveCode} (${doc.fromDateKey}–${doc.toDateKey}) exceeding threshold (${threshold}d).`,
                  deepLink: '/app/leaves',
                  metadata: { leaveRequestId: doc._id.toString() },
                },
                config
              )
            )
          );
          return doc.toObject();
        }

        // Final Approval: compute impacted timetable sessions -> enforce requireSubstituteBeforeApproval if set -> commit balance -> spawn SubstitutionAssignments
        const preview = await previewLeaveApplication({
          institutionId: user.institutionId,
          educatorId: doc.educatorId.toString(),
          applicantUserId: doc.submittedByUserId.toString(),
          applicantRole: 'TEACHER',
          input: {
            leaveCode: doc.leaveCode,
            fromDateKey: doc.fromDateKey,
            toDateKey: doc.toDateKey,
            durationMode: doc.durationMode,
            halfDaySession: doc.halfDaySession,
            periodSelections: doc.periodSelections,
          },
          redisUrl: config.REDIS_URL,
        });

        const inlineMap = new Map(
          (parsed.data.inlineSubstitutions || []).map((i) => [`${i.dateKey}:${i.sessionId}`, i])
        );

        if (settings.requireSubstituteBeforeApproval && preview.impactedSessions.length > 0) {
          const allCovered = preview.impactedSessions.every(
            (s) =>
              inlineMap.has(`${s.dateKey}:${s.sessionId}`) ||
              (doc.proposedSubstituteEducatorId && doc.peerAcceptanceStatus === 'ACCEPTED')
          );
          if (!allCovered) {
            throw Object.assign(
              new Error('Institution policy requires assigning substitutes for all impacted classes before approving.'),
              { status: 422 }
            );
          }
        }

        await commitPendingToUsed({
          institutionId: user.institutionId,
          academicYearId: doc.academicYearId.toString(),
          educatorId: doc.educatorId.toString(),
          leaveCode: doc.leaveCode,
          days: doc.countedDays,
        });

        doc.status = 'APPROVED';
        doc.impactedSessionCount = preview.impactedSessions.length;
        await doc.save();

        // Create SubstitutionAssignment docs per impacted session
        for (const imp of preview.impactedSessions) {
          if (!imp.timetableId || !Types.ObjectId.isValid(imp.timetableId)) continue;
          const createdSub = await SubstitutionAssignment.findOneAndUpdate(
            {
              institutionId: doc.institutionId,
              leaveRequestId: doc._id,
              dateKey: imp.dateKey,
              sessionId: new Types.ObjectId(imp.sessionId),
            },
            {
              $setOnInsert: {
                institutionId: doc.institutionId,
                timetableId: new Types.ObjectId(imp.timetableId),
                leaveRequestId: doc._id,
                leaveEducatorId: doc.educatorId,
                departmentId: doc.departmentId,
                dateKey: imp.dateKey,
                date: parseDateKeyToUtcDate(imp.dateKey),
                day: imp.day,
                period: imp.slot,
                sessionDuration: imp.duration,
                sessionId: new Types.ObjectId(imp.sessionId),
                courseId: new Types.ObjectId(imp.courseId),
                cohortId: new Types.ObjectId(imp.cohortId),
                venueId: new Types.ObjectId(imp.venueId),
                sessionType: imp.sessionType,
                status: 'UNASSIGNED',
              },
            },
            { upsert: true, returnDocument: 'after' }
          );

          const inlinePick = inlineMap.get(`${imp.dateKey}:${imp.sessionId}`);
          const targetSubId =
            inlinePick?.substituteEducatorId ||
            (doc.proposedSubstituteEducatorId && doc.peerAcceptanceStatus === 'ACCEPTED'
              ? doc.proposedSubstituteEducatorId.toString()
              : undefined);

          if (targetSubId) {
            await assignSubstituteToAssignment({
              institutionId: user.institutionId,
              actorUserId: user.userId,
              actorRole: user.role,
              actorDepartmentId: user.departmentId,
              assignmentId: createdSub._id.toString(),
              substituteEducatorId: targetSubId,
              overrideSoftConstraint: inlinePick?.overrideSoftConstraint,
              assignmentSource: inlinePick ? 'HOD_ASSIGNED' : 'PEER_PROPOSED',
              config,
            }).catch(() => undefined);
          }
        }

        const coveredFinal = await SubstitutionAssignment.countDocuments({
          institutionId: doc.institutionId,
          leaveRequestId: doc._id,
          status: { $in: ['ASSIGNED', 'COMPLETED'] },
        });
        doc.coveredSessionCount = coveredFinal;
        await doc.save();

        await invalidateTenantCalendarCache(user.institutionId, config.REDIS_URL);

        await dispatchNotification(
          {
            institutionId: user.institutionId,
            recipientUserId: doc.submittedByUserId.toString(),
            educatorId: doc.educatorId.toString(),
            type: 'LEAVE_APPROVED',
            title: `Leave Approved (${doc.leaveCode})`,
            body: `Your ${doc.countedDays}-day leave (${doc.fromDateKey} to ${doc.toDateKey}) has been approved.`,
            deepLink: '/app/teacher?tab=leave',
            metadata: { leaveRequestId: doc._id.toString() },
          },
          config
        );

        await recordAuditLog({
          institutionId: user.institutionId,
          userId: user.userId,
          action: 'LEAVE_REQUEST_APPROVED',
          resourceType: 'LeaveRequest',
          resourceId: doc._id.toString(),
          diff: {
            countedDays: doc.countedDays,
            impactedSessionCount: doc.impactedSessionCount,
            coveredSessionCount: coveredFinal,
          },
          req,
        });

        return doc.toObject();
      });

      res.status(200).json({ request: { ...updated, id: updated._id.toString() } });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Approval Decision Failed', err?.message || 'Could not process leave decision.');
    }
  }

  async function getSubstitutionCandidates(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    try {
      let params: {
        assignmentId?: string;
        dateKey: string;
        day?: number;
        period: number;
        duration: number;
        courseId: string;
        cohortId: string;
        departmentId: string;
        leaveEducatorId: string;
      };

      const assignmentId = typeof req.query.assignmentId === 'string' ? req.query.assignmentId : undefined;
      if (assignmentId && Types.ObjectId.isValid(assignmentId)) {
        const doc = await TenantContext.run(user.institutionId, () =>
          SubstitutionAssignment.findOne({
            _id: new Types.ObjectId(assignmentId),
            institutionId: new Types.ObjectId(user.institutionId),
          }).lean()
        );
        if (!doc) {
          problem(res, 404, 'Assignment Not Found', 'Substitution assignment does not exist.');
          return;
        }
        params = {
          assignmentId,
          dateKey: doc.dateKey,
          day: doc.day,
          period: doc.period,
          duration: doc.sessionDuration,
          courseId: doc.courseId.toString(),
          cohortId: doc.cohortId.toString(),
          departmentId: doc.departmentId.toString(),
          leaveEducatorId: doc.leaveEducatorId.toString(),
        };
      } else {
        const dateKey = String(req.query.dateKey || '');
        const period = Number(req.query.period);
        const duration = Number(req.query.duration || 1);
        const courseId = String(req.query.courseId || '');
        const cohortId = String(req.query.cohortId || '');
        const departmentId = String(req.query.departmentId || user.departmentId || '');
        const leaveEducatorId = String(req.query.leaveEducatorId || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Number.isInteger(period) || !leaveEducatorId) {
          problem(
            res,
            400,
            'Invalid Query',
            'Provide either assignmentId or (dateKey, period, courseId, cohortId, departmentId, leaveEducatorId).'
          );
          return;
        }
        params = { dateKey, period, duration, courseId, cohortId, departmentId, leaveEducatorId };
      }

      const ranked = await rankSubstitutionCandidates({
        institutionId: user.institutionId,
        ...params,
      });
      res.status(200).json(ranked);
    } catch (err: any) {
      problem(res, err?.status || 500, 'Candidate Ranking Failed', err?.message || 'Unable to rank candidates.');
    }
  }

  async function assignSubstitute(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const parsed = AssignSubstitutionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid assignment payload');
      return;
    }

    try {
      const result = await assignSubstituteToAssignment({
        institutionId: user.institutionId,
        actorUserId: user.userId,
        actorRole: user.role,
        actorDepartmentId: user.departmentId,
        assignmentId: parsed.data.assignmentId,
        substituteEducatorId: parsed.data.substituteEducatorId,
        overrideSoftConstraint: parsed.data.overrideSoftConstraint,
        notes: parsed.data.notes,
        config,
      });
      res.status(200).json({ assignment: { ...result, id: result._id.toString() } });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Substitution Assignment Failed', err?.message || 'Error assigning substitute.');
    }
  }

  async function removeSubstitute(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const assignmentId = String(req.params.assignmentId || '');
    if (!Types.ObjectId.isValid(assignmentId)) {
      problem(res, 400, 'Invalid Assignment ID', 'assignmentId parameter is invalid.');
      return;
    }

    try {
      const result = await unassignSubstitution({
        institutionId: user.institutionId,
        actorUserId: user.userId,
        actorRole: user.role,
        actorDepartmentId: user.departmentId,
        assignmentId,
        config,
      });
      res.status(200).json({ assignment: { ...result, id: result._id.toString() } });
    } catch (err: any) {
      problem(res, err?.status || 500, 'Remove Substitute Failed', err?.message || 'Unable to unassign substitute.');
    }
  }

  async function listMyNotifications(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const unreadOnly = req.query.unreadOnly === 'true';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 40)));

    const data = await TenantContext.run(user.institutionId, async () => {
      const filter: Record<string, any> = {
        institutionId: new Types.ObjectId(user.institutionId),
        recipientUserId: new Types.ObjectId(user.userId),
        ...(unreadOnly ? { isRead: false } : {}),
      };
      const [items, unreadCount] = await Promise.all([
        Notification.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
        Notification.countDocuments({
          institutionId: new Types.ObjectId(user.institutionId),
          recipientUserId: new Types.ObjectId(user.userId),
          isRead: false,
        }),
      ]);
      return {
        notifications: items.map((n) => ({ ...n, id: n._id.toString(), _id: undefined })),
        unreadCount,
      };
    });

    res.status(200).json(data);
  }

  async function markNotificationsRead(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const parsed = MarkNotificationsReadSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid notification read payload');
      return;
    }

    const updated = await TenantContext.run(user.institutionId, async () => {
      const filter: Record<string, any> = {
        institutionId: new Types.ObjectId(user.institutionId),
        recipientUserId: new Types.ObjectId(user.userId),
        isRead: false,
      };
      if (!parsed.data.markAll && Array.isArray(parsed.data.ids) && parsed.data.ids.length > 0) {
        const objIds = parsed.data.ids
          .filter((id) => Types.ObjectId.isValid(id))
          .map((id) => new Types.ObjectId(id));
        filter._id = { $in: objIds };
      }
      const r = await Notification.updateMany(filter, {
        $set: { isRead: true, readAt: new Date() },
      });
      const unreadCount = await Notification.countDocuments({
        institutionId: new Types.ObjectId(user.institutionId),
        recipientUserId: new Types.ObjectId(user.userId),
        isRead: false,
      });
      return { modifiedCount: r.modifiedCount, unreadCount };
    });

    res.status(200).json(updated);
  }

  return {
    listPolicies,
    upsertPolicies,
    getMyBalances,
    adjustBalance,
    previewMyLeave,
    uploadAttachment,
    downloadAttachment,
    submitMyLeave,
    listMyRequests,
    cancelMyRequest,
    listPeerRequests,
    respondPeerRequest,
    listApprovalQueue,
    decideLeave,
    getSubstitutionCandidates,
    assignSubstitute,
    removeSubstitute,
    listMyNotifications,
    markNotificationsRead,
  };
}
