import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  type EnvConfig,
  SessionOverrideRequestSchema,
  OnTheFlyAdjustmentRequestSchema,
} from '@chronosai/shared-types';
import {
  Timetable,
  Term,
  Course,
  CourseOffering,
  Educator,
  Venue,
  VenueType,
  Cohort,
  StudentGroup,
  User,
  syncTimetableSlots,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { invalidateTenantCalendarCache } from '../services/calendarCacheService.js';
import { buildSolveRequest } from '../solver/solveRequestBuilder.js';
import {
  solveAndPersistTimetable,
  SolverInfeasibleError,
  SolverConnectionError,
  SolverTimeoutError,
} from '../solver/timetableSolverAdapter.js';
import {
  enqueueSolveJob,
  getSolveJobById,
  listSolveJobs,
  cancelSolveJob,
  subscribeSolveJobEvents,
  JobQueueLimitError,
} from '../services/solverJobService.js';
import { recordAuditLog } from '../utils/auditLogger.js';

async function syncSlotsForTimetable(timetable: any, redisUrl?: string) {
  const electiveOfferings = await CourseOffering.find({
    electiveBasketId: { $ne: null },
  })
    .select('_id')
    .lean();
  const electiveIds = new Set(electiveOfferings.map((o: any) => o._id.toString()));
  const count = await syncTimetableSlots(timetable, electiveIds);
  if (timetable.status === 'PUBLISHED') {
    await invalidateTenantCalendarCache(timetable.institutionId.toString(), redisUrl);
  }
  return count;
}

export async function populateTimetableDoc(timetable: any) {
  const courseIds = timetable.sessions.map((s: any) => s.courseId);
  const educatorIds = timetable.sessions.map((s: any) => s.educatorId);
  const venueIds = timetable.sessions.map((s: any) => s.venueId);
  const cohortIds = timetable.sessions.map((s: any) => s.cohortId);

  const [courses, educators, venues, cohorts] = await Promise.all([
    Course.find({ _id: { $in: courseIds } }),
    Educator.find({ _id: { $in: educatorIds } }),
    Venue.find({ _id: { $in: venueIds } }),
    Cohort.find({ _id: { $in: cohortIds } }),
  ]);

  const courseMap = new Map(courses.map((c) => [c._id.toString(), c]));
  const educatorMap = new Map(educators.map((e) => [e._id.toString(), e]));
  const venueMap = new Map(venues.map((v) => [v._id.toString(), v]));
  const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));

  const populatedSessions = timetable.sessions.map((s: any) => {
    const courseIdKey = (s.courseId?._id ?? s.courseId)?.toString() || '';
    const educatorIdKey = (s.educatorId?._id ?? s.educatorId)?.toString() || '';
    const venueIdKey = (s.venueId?._id ?? s.venueId)?.toString() || '';
    const cohortIdKey = (s.cohortId?._id ?? s.cohortId)?.toString() || '';

    const c = courseMap.get(courseIdKey);
    const e = educatorMap.get(educatorIdKey);
    const v = venueMap.get(venueIdKey);
    const co = cohortMap.get(cohortIdKey);

    return {
      ...(typeof s.toObject === 'function' ? s.toObject() : s),
      id: s._id?.toString() || s.id,
      courseCode: c?.code,
      courseName: c?.name,
      educatorName: e?.name,
      educatorCode: e?.employeeCode,
      venueCode: v?.code,
      venueName: v?.name || v?.code,
      cohortCode: co?.code,
      cohortName: co?.name || co?.code,
      startSlot: s.slot ?? s.startSlotIndex ?? 0,
      duration: s.duration ?? s.durationSlots ?? 1,
      day: s.day ?? s.dayOfWeek ?? 1,
      sessionType: s.sessionType || 'LECTURE',
      isOverridden: Boolean(s.isOverridden),
      overrideReason: s.overrideReason || '',
      overriddenRestrictions: s.overriddenRestrictions || [],
      overrideDetails: s.overrideDetails,
    };
  });

  const responseObj = timetable.toObject();
  responseObj.sessions = populatedSessions;
  return responseObj;
}

export function createTimetableController(config: EnvConfig) {
  return {
    /**
     * POST /api/timetables/solve
     * Compiles academic data and executes the CP-SAT solver.
     */
    solve: async (req: Request, res: Response) => {
      const institutionId = req.user?.institutionId || TenantContext.getTenantId();
      if (!institutionId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/missing-tenant',
          title: 'Tenant Context Missing',
          status: 400,
          detail: 'No institution context found in request.',
          instance: req.originalUrl,
        });
      }

      const {
        academicYear,
        term,
        timeLimitSeconds,
        searchWorkers,
        randomSeed,
        relativeGapLimit,
        incrementalMode,
        stabilityWeight,
        parentTimetableId,
        fixedOfferingIds,
        softConstraintWeights,
        async: asyncFlag,
        idempotencyKey,
        bypassCache,
      } = req.body || {};

      // Support opt-in asynchronous execution via POST /solve?async=true or Prefer: respond-async
      const preferHeader = String(req.headers.prefer || '').toLowerCase();
      if (asyncFlag === true || req.query.async === 'true' || preferHeader.includes('respond-async')) {
        try {
          const headerKey = req.headers['idempotency-key'];
          const effectiveKey =
            typeof idempotencyKey === 'string' && idempotencyKey.trim()
              ? idempotencyKey.trim()
              : typeof headerKey === 'string' && headerKey.trim()
              ? headerKey.trim()
              : undefined;

          const { job, deduplicated, cacheHit } = await enqueueSolveJob({
            institutionId,
            userId: req.user?.userId,
            academicYear,
            term,
            timeLimitSeconds: timeLimitSeconds ? Number(timeLimitSeconds) : undefined,
            searchWorkers: searchWorkers ? Number(searchWorkers) : undefined,
            randomSeed: randomSeed !== undefined ? Number(randomSeed) : undefined,
            relativeGapLimit: relativeGapLimit !== undefined ? Number(relativeGapLimit) : undefined,
            incrementalMode: Boolean(incrementalMode),
            stabilityWeight: stabilityWeight !== undefined ? Number(stabilityWeight) : undefined,
            parentTimetableId,
            fixedOfferingIds: Array.isArray(fixedOfferingIds) ? fixedOfferingIds : undefined,
            softConstraintWeights,
            idempotencyKey: effectiveKey,
            bypassCache: Boolean(bypassCache),
            solverUrl: config.SOLVER_URL,
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
          });

          const statusCode = job.status === 'SUCCEEDED' ? 200 : 202;
          return res.status(statusCode).json({
            jobId: job.jobId,
            status: job.status,
            progress: job.progress,
            phase: job.phase,
            cacheHit,
            deduplicated,
            timetableId: job.timetableId ? String(job.timetableId) : undefined,
            generationRunId: job.generationRunId ? String(job.generationRunId) : undefined,
            error: job.error,
          });
        } catch (err: any) {
          if (err instanceof JobQueueLimitError) {
            return res.status(429).json({
              type: 'https://chronosai.internal/errors/queue-limit',
              title: 'Solver Queue Capacity Reached',
              status: 429,
              detail: err.message,
              instance: req.originalUrl,
            });
          }
          throw err;
        }
      }

      try {
        const payload = await buildSolveRequest(institutionId, {
          academicYear,
          term,
          timeLimitSeconds: timeLimitSeconds ? Number(timeLimitSeconds) : undefined,
          searchWorkers: searchWorkers ? Number(searchWorkers) : undefined,
          randomSeed: randomSeed !== undefined ? Number(randomSeed) : undefined,
          relativeGapLimit: relativeGapLimit !== undefined ? Number(relativeGapLimit) : undefined,
          incrementalMode: Boolean(incrementalMode),
          stabilityWeight: stabilityWeight !== undefined ? Number(stabilityWeight) : undefined,
          parentTimetableId,
          fixedOfferingIds: Array.isArray(fixedOfferingIds) ? fixedOfferingIds : undefined,
          softConstraintWeights,
        });

        const { timetable, result, generationRunId } = await solveAndPersistTimetable(
          payload,
          config.SOLVER_URL,
          { triggeredBy: req.user?.userId, parentTimetableId }
        );
        const populatedTimetable = await populateTimetableDoc(timetable);

        await recordAuditLog({
          institutionId,
          userId: req.user?.userId,
          action: 'SOLVE_TRIGGERED',
          resourceType: 'Timetable',
          resourceId: timetable._id?.toString(),
          diff: { academicYear, term, status: timetable.status, generationRunId },
          req,
        });

        return res.status(201).json({
          message: 'Timetable solved and draft saved successfully',
          timetable: populatedTimetable,
          generationRunId,
          solverMetrics: (result as any).metrics || {
            status: result.status,
            solveTimeMs: result.solveTimeMs,
            objectiveValue: result.objectiveValue,
            gapPercent: result.gapPercent,
          },
        });
      } catch (err: any) {
        if (err instanceof SolverInfeasibleError) {
          return res.status(422).json({
            type: err.type,
            title: err.title,
            status: 422,
            detail: err.musExplanation,
            musExplanation: err.musExplanation,
            conflictingRuleIds: err.conflictingRuleIds,
            instance: req.originalUrl,
          });
        }

        if (err instanceof SolverConnectionError) {
          return res.status(503).json({
            type: err.type,
            title: err.title,
            status: 503,
            detail: err.message,
            instance: req.originalUrl,
          });
        }

        if (err instanceof SolverTimeoutError || err.status === 504) {
          return res.status(504).json({
            type: err.type || 'https://chronosai.internal/errors/solver-timeout',
            title: err.title || 'Solver Gateway Timeout',
            status: 504,
            detail: err.message,
            instance: req.originalUrl,
          });
        }

        throw err;
      }
    },

    /**
     * POST /api/timetables/jobs
     * Enqueues a background timetable optimization job with idempotency, result caching,
     * and bounded concurrency.
     */
    enqueueJob: async (req: Request, res: Response) => {
      const institutionId = req.user?.institutionId || TenantContext.getTenantId();
      if (!institutionId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/missing-tenant',
          title: 'Tenant Context Missing',
          status: 400,
          detail: 'No institution context found in request.',
          instance: req.originalUrl,
        });
      }

      const {
        academicYear,
        term,
        timeLimitSeconds,
        searchWorkers,
        randomSeed,
        relativeGapLimit,
        incrementalMode,
        stabilityWeight,
        parentTimetableId,
        fixedOfferingIds,
        softConstraintWeights,
        idempotencyKey,
        bypassCache,
      } = req.body || {};

      const headerKey = req.headers['idempotency-key'];
      const effectiveKey =
        typeof idempotencyKey === 'string' && idempotencyKey.trim()
          ? idempotencyKey.trim()
          : typeof headerKey === 'string' && headerKey.trim()
          ? headerKey.trim()
          : undefined;

      try {
        const { job, deduplicated, cacheHit } = await enqueueSolveJob({
          institutionId,
          userId: req.user?.userId,
          academicYear,
          term,
          timeLimitSeconds: timeLimitSeconds ? Number(timeLimitSeconds) : undefined,
          searchWorkers: searchWorkers ? Number(searchWorkers) : undefined,
          randomSeed: randomSeed !== undefined ? Number(randomSeed) : undefined,
          relativeGapLimit: relativeGapLimit !== undefined ? Number(relativeGapLimit) : undefined,
          incrementalMode: Boolean(incrementalMode),
          stabilityWeight: stabilityWeight !== undefined ? Number(stabilityWeight) : undefined,
          parentTimetableId,
          fixedOfferingIds: Array.isArray(fixedOfferingIds) ? fixedOfferingIds : undefined,
          softConstraintWeights,
          idempotencyKey: effectiveKey,
          bypassCache: Boolean(bypassCache),
          solverUrl: config.SOLVER_URL,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });

        let populatedTimetable: any = undefined;
        if (job.status === 'SUCCEEDED' && job.timetableId) {
          const ttDoc = await Timetable.findById(job.timetableId);
          if (ttDoc) {
            populatedTimetable = await populateTimetableDoc(ttDoc);
          }
        }

        const httpStatus = job.status === 'SUCCEEDED' ? 200 : 202;
        return res.status(httpStatus).json({
          jobId: job.jobId,
          status: job.status,
          progress: job.progress,
          phase: job.phase,
          cacheHit,
          deduplicated,
          idempotencyKey: job.idempotencyKey,
          inputHash: job.inputHash,
          timetableId: job.timetableId ? String(job.timetableId) : undefined,
          generationRunId: job.generationRunId ? String(job.generationRunId) : undefined,
          timetable: populatedTimetable,
          error: job.error,
          createdAt: job.createdAt,
          completedAt: job.completedAt,
        });
      } catch (err: any) {
        if (err instanceof JobQueueLimitError) {
          return res.status(429).json({
            type: 'https://chronosai.internal/errors/queue-limit',
            title: 'Solver Queue Capacity Reached',
            status: 429,
            detail: err.message,
            instance: req.originalUrl,
          });
        }
        throw err;
      }
    },

    /**
     * GET /api/timetables/jobs
     */
    listJobs: async (req: Request, res: Response) => {
      const institutionId = req.user?.institutionId || TenantContext.getTenantId();
      if (!institutionId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/missing-tenant',
          title: 'Tenant Context Missing',
          status: 400,
          detail: 'No institution context found in request.',
          instance: req.originalUrl,
        });
      }
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
      const jobs = await listSolveJobs(institutionId, limit);
      return res.status(200).json(
        jobs.map((j) => ({
          jobId: j.jobId,
          status: j.status,
          progress: j.progress,
          phase: j.phase,
          cacheHit: j.cacheHit,
          idempotencyKey: j.idempotencyKey,
          academicYear: j.academicYear,
          term: j.term,
          timetableId: j.timetableId ? String(j.timetableId) : undefined,
          generationRunId: j.generationRunId ? String(j.generationRunId) : undefined,
          error: j.error,
          createdAt: j.createdAt,
          startedAt: j.startedAt,
          completedAt: j.completedAt,
        }))
      );
    },

    /**
     * GET /api/timetables/jobs/:jobId
     */
    getJobStatus: async (req: Request, res: Response) => {
      const institutionId = req.user?.institutionId || TenantContext.getTenantId();
      if (!institutionId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/missing-tenant',
          title: 'Tenant Context Missing',
          status: 400,
          detail: 'No institution context found in request.',
          instance: req.originalUrl,
        });
      }
      const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
      const job = await getSolveJobById(institutionId, jobId);
      if (!job) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Solver Job Not Found',
          status: 404,
          detail: `Solver job '${jobId}' does not exist for this institution.`,
          instance: req.originalUrl,
        });
      }

      let populatedTimetable: any = undefined;
      if (job.status === 'SUCCEEDED' && job.timetableId && req.query.includeTimetable !== 'false') {
        const ttDoc = await Timetable.findById(job.timetableId);
        if (ttDoc) {
          populatedTimetable = await populateTimetableDoc(ttDoc);
        }
      }

      return res.status(200).json({
        jobId: job.jobId,
        status: job.status,
        progress: job.progress,
        phase: job.phase,
        cacheHit: job.cacheHit,
        idempotencyKey: job.idempotencyKey,
        inputHash: job.inputHash,
        academicYear: job.academicYear,
        term: job.term,
        solverParams: job.solverParams,
        timetableId: job.timetableId ? String(job.timetableId) : undefined,
        generationRunId: job.generationRunId ? String(job.generationRunId) : undefined,
        timetable: populatedTimetable,
        error: job.error,
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        completedAt: job.completedAt,
      });
    },

    /**
     * POST /api/timetables/jobs/:jobId/cancel
     */
    cancelJob: async (req: Request, res: Response) => {
      const institutionId = req.user?.institutionId || TenantContext.getTenantId();
      if (!institutionId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/missing-tenant',
          title: 'Tenant Context Missing',
          status: 400,
          detail: 'No institution context found in request.',
          instance: req.originalUrl,
        });
      }
      const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
      const job = await cancelSolveJob(institutionId, jobId, config.SOLVER_URL);
      if (!job) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Solver Job Not Found',
          status: 404,
          detail: `Solver job '${jobId}' does not exist for this institution.`,
          instance: req.originalUrl,
        });
      }

      return res.status(200).json({
        jobId: job.jobId,
        status: job.status,
        progress: job.progress,
        phase: job.phase,
        completedAt: job.completedAt,
        error: job.error,
      });
    },

    /**
     * GET /api/timetables/jobs/:jobId/stream
     * Server-Sent Events (SSE) progress feed for an asynchronous solver job.
     */
    streamJob: async (req: Request, res: Response) => {
      const institutionId = req.user?.institutionId || TenantContext.getTenantId();
      if (!institutionId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/missing-tenant',
          title: 'Tenant Context Missing',
          status: 400,
          detail: 'No institution context found in request.',
          instance: req.originalUrl,
        });
      }

      const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
      const initialJob = await getSolveJobById(institutionId, jobId);
      if (!initialJob) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Solver Job Not Found',
          status: 404,
          detail: `Solver job '${jobId}' does not exist for this institution.`,
          instance: req.originalUrl,
        });
      }

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const writeEvent = (eventName: string, payload: unknown) => {
        res.write(`event: ${eventName}\n`);
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      writeEvent('status', {
        jobId: initialJob.jobId,
        status: initialJob.status,
        progress: initialJob.progress,
        phase: initialJob.phase,
        cacheHit: initialJob.cacheHit,
        timetableId: initialJob.timetableId ? String(initialJob.timetableId) : undefined,
        generationRunId: initialJob.generationRunId ? String(initialJob.generationRunId) : undefined,
        error: initialJob.error,
      });

      if (['SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(initialJob.status)) {
        res.end();
        return;
      }

      let closed = false;
      const heartbeat = setInterval(() => {
        if (!closed) {
          res.write(': keepalive\n\n');
        }
      }, 15_000);
      heartbeat.unref?.();

      const unsubscribe = subscribeSolveJobEvents(jobId, (evt) => {
        if (closed) return;
        writeEvent('status', evt);
        if (['SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(evt.status)) {
          cleanup();
          res.end();
        }
      });

      const cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
      };

      req.on('close', cleanup);
    },

    /**
     * GET /api/timetables
     * Lists timetables for the active tenant.
     */
    list: async (req: Request, res: Response) => {
      const { academicYear, term, status } = req.query;
      const query: any = {};

      if (academicYear) query.academicYear = String(academicYear);
      if (term) query.term = String(term);
      if (status) query.status = String(status);

      const timetables = await Timetable.find(query).sort({ createdAt: -1 });
      return res.status(200).json(timetables);
    },

    /**
     * GET /api/timetables/active
     * Retrieves active published timetable, or falls back to latest draft.
     */
    getActive: async (req: Request, res: Response) => {
      let timetable = await Timetable.findOne({ status: 'PUBLISHED' }).sort({ publishedAt: -1, version: -1, createdAt: -1 });
      if (!timetable) {
        timetable = await Timetable.findOne().sort({ version: -1, createdAt: -1 });
      }

      if (!timetable) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: 'No timetable exists for this institution',
          instance: req.originalUrl,
        });
      }

      const populated = await populateTimetableDoc(timetable);
      return res.status(200).json(populated);
    },

    /**
     * GET /api/timetables/:id
     * Retrieves single timetable with enriched session metadata.
     */
    getById: async (req: Request, res: Response) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!id || !Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Timetable ID',
          status: 400,
          detail: `ID '${id}' is not a valid ObjectId`,
          instance: req.originalUrl,
        });
      }

      const timetable = await Timetable.findById(id);
      if (!timetable) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${id}' does not exist or belongs to another institution.`,
          instance: req.originalUrl,
        });
      }

      const populated = await populateTimetableDoc(timetable);
      return res.status(200).json(populated);
    },

    /**
     * PATCH /api/timetables/:id/publish
     * Promotes draft timetable to PUBLISHED status.
     * Requires ADMIN role and verified email address.
     */
    publish: async (req: Request, res: Response) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!id || !Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Timetable ID',
          status: 400,
          detail: `ID '${id}' is not a valid ObjectId`,
          instance: req.originalUrl,
        });
      }

      // Check email verification requirement (token payload or database lookup)
      let isVerified = req.user?.emailVerified;
      if (!isVerified && req.user?.userId) {
        const userDoc = await User.findById(req.user.userId, null, { skipTenantScoping: true });
        isVerified = userDoc?.emailVerified ?? false;
      }

      if (!isVerified) {
        return res.status(403).json({
          type: 'https://chronosai.internal/errors/forbidden',
          title: 'Email Verification Required',
          status: 403,
          detail: 'Official institutional publication of timetables requires a verified administrator email address.',
          instance: req.originalUrl,
        });
      }

      const timetable = await Timetable.findById(id);
      if (!timetable) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${id}' does not exist or belongs to another institution.`,
          instance: req.originalUrl,
        });
      }

      // Archive previously published timetables for this academic year & term
      const previouslyPublished = await Timetable.find({
        _id: { $ne: timetable._id },
        academicYear: timetable.academicYear,
        term: timetable.term,
        status: 'PUBLISHED',
      })
        .select('_id')
        .lean();

      await Timetable.updateMany(
        {
          _id: { $ne: timetable._id },
          academicYear: timetable.academicYear,
          term: timetable.term,
          status: 'PUBLISHED',
        },
        {
          $set: { status: 'ARCHIVED' },
        }
      );

      timetable.status = 'PUBLISHED';
      timetable.publishedAt = new Date();
      if (req.user?.userId && Types.ObjectId.isValid(req.user.userId)) {
        timetable.publishedBy = new Types.ObjectId(req.user.userId);
      }

      await timetable.save();

      // Keep matching Term.activeTimetableId & calendar projection cache synced
      const prevIds = previouslyPublished.map((p) => p._id);
      if (timetable.termId) {
        await Term.updateOne(
          { _id: timetable.termId, institutionId: timetable.institutionId },
          { $set: { activeTimetableId: timetable._id } }
        );
      } else {
        const termMatchQuery: Record<string, any> =
          prevIds.length > 0
            ? {
                institutionId: timetable.institutionId,
                $or: [
                  { activeTimetableId: { $in: prevIds } },
                  { code: timetable.academicYear, type: timetable.term },
                  { status: 'ACTIVE', type: timetable.term },
                ],
              }
            : {
                institutionId: timetable.institutionId,
                $or: [
                  { code: timetable.academicYear, type: timetable.term },
                  { status: 'ACTIVE', type: timetable.term },
                ],
              };
        const matchedTerm = await Term.findOneAndUpdate(
          termMatchQuery,
          { $set: { activeTimetableId: timetable._id } },
          { returnDocument: 'after' }
        ).lean();
        if (matchedTerm && !timetable.termId) {
          timetable.termId = (matchedTerm as any)._id;
          if (!timetable.academicYearId) {
            timetable.academicYearId = (matchedTerm as any).academicYearId;
          }
          await timetable.save();
        }
      }
      await invalidateTenantCalendarCache(timetable.institutionId.toString(), config.REDIS_URL);

      await recordAuditLog({
        institutionId: timetable.institutionId,
        userId: req.user?.userId,
        action: 'TIMETABLE_PUBLISHED',
        resourceType: 'Timetable',
        resourceId: timetable._id.toString(),
        diff: { version: timetable.version, status: 'PUBLISHED' },
        req,
      });

      return res.status(200).json({
        message: 'Timetable successfully published',
        timetable,
      });
    },

    /**
     * POST /api/timetables/:id/disrupt
     * Autonomous Faculty/Venue Disruption Recovery Engine.
     * Reallocates broken sessions with qualified replacements while preserving >= 97% of unaffected sessions.
     */
    disrupt: async (req: Request, res: Response) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!id || !Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Timetable ID',
          status: 400,
          detail: `ID '${id}' is not a valid ObjectId`,
          instance: req.originalUrl,
        });
      }

      const timetable = await Timetable.findById(id);
      if (!timetable) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${id}' does not exist or belongs to another institution.`,
          instance: req.originalUrl,
        });
      }

      const { scenario, educatorId, venueId, day, slot, dryRun } = req.body || {};
      if (!scenario || !['FACULTY_ABSENCE', 'VENUE_UNAVAILABLE'].includes(scenario)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Disruption Scenario',
          status: 400,
          detail: "Scenario must be either 'FACULTY_ABSENCE' or 'VENUE_UNAVAILABLE'",
          instance: req.originalUrl,
        });
      }

      const targetDay = Number(day);
      if (!Number.isInteger(targetDay) || targetDay < 1 || targetDay > 7) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Disruption Day',
          status: 400,
          detail: 'Day must be an integer between 1 and 7',
          instance: req.originalUrl,
        });
      }

      let targetSlot: number | null = null;
      if (slot !== undefined && slot !== null && slot !== '') {
        targetSlot = Number(slot);
        if (!Number.isInteger(targetSlot) || targetSlot < 0 || targetSlot > 15) {
          return res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Invalid Disruption Slot',
            status: 400,
            detail: 'Slot must be an integer between 0 and 15',
            instance: req.originalUrl,
          });
        }
      }

      const isDryRun = Boolean(dryRun);

      let targetEducator: any = null;
      let targetVenue: any = null;

      if (scenario === 'FACULTY_ABSENCE') {
        if (!educatorId) {
          return res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Missing Educator ID',
            status: 400,
            detail: 'educatorId is required for FACULTY_ABSENCE scenario',
            instance: req.originalUrl,
          });
        }

        if (Types.ObjectId.isValid(educatorId)) {
          targetEducator = await Educator.findById(educatorId);
        }
        if (!targetEducator) {
          targetEducator = await Educator.findOne({
            $or: [{ employeeCode: educatorId }, { name: educatorId }],
          });
        }
        if (!targetEducator) {
          return res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'Educator Not Found',
            status: 404,
            detail: `Educator '${educatorId}' could not be found`,
            instance: req.originalUrl,
          });
        }
      } else {
        if (!venueId) {
          return res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Missing Venue ID',
            status: 400,
            detail: 'venueId is required for VENUE_UNAVAILABLE scenario',
            instance: req.originalUrl,
          });
        }

        if (Types.ObjectId.isValid(venueId)) {
          targetVenue = await Venue.findById(venueId);
        }
        if (!targetVenue) {
          targetVenue = await Venue.findOne({
            $or: [{ code: venueId }, { name: venueId }],
          });
        }
        if (!targetVenue) {
          return res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'Venue Not Found',
            status: 404,
            detail: `Venue '${venueId}' could not be found`,
            instance: req.originalUrl,
          });
        }
      }

      // Identify affected sessions (full day or specific period covering targetSlot)
      const affectedSessions = timetable.sessions.filter((s: any) => {
        const sDay = s.day ?? s.dayOfWeek;
        if (sDay !== targetDay) return false;
        if (targetSlot !== null) {
          const sSlot = s.slot ?? s.startSlotIndex ?? 0;
          const sDur = s.duration ?? s.durationSlots ?? 1;
          if (targetSlot < sSlot || targetSlot >= sSlot + sDur) return false;
        }
        if (scenario === 'FACULTY_ABSENCE') {
          return (s.educatorId?._id ?? s.educatorId)?.toString() === targetEducator._id.toString();
        } else {
          return (s.venueId?._id ?? s.venueId)?.toString() === targetVenue._id.toString();
        }
      });

      if (affectedSessions.length === 0) {
        const populated = await populateTimetableDoc(timetable);
        return res.status(200).json({
          success: true,
          dryRun: isDryRun,
          scenario,
          message: 'No sessions affected by this disruption scenario',
          affectedCount: 0,
          reassignedCount: 0,
          retainedPercentage: 100,
          reassignments: [],
          timetable: populated,
        });
      }

      const reassignments: any[] = [];
      const unresolved: any[] = [];

      if (scenario === 'FACULTY_ABSENCE') {
        const allEducators = await Educator.find({
          _id: { $ne: targetEducator._id },
        });

        for (const s of affectedSessions) {
          const sessionSlot = s.slot ?? s.startSlotIndex ?? 0;
          const sessionDur = s.duration ?? s.durationSlots ?? 1;
          const courseIdStr = (s.courseId?._id ?? s.courseId)?.toString() || '';

          const qualifiedCandidates = allEducators.filter((cand) => {
            // Must have course in qualifiedCourseIds
            const isQualified = cand.qualifiedCourseIds?.some(
              (cId: any) => (cId?._id ?? cId)?.toString() === courseIdStr
            );
            if (!isQualified) return false;

            // Must not be in unavailableSlots
            const isUnavailable = cand.unavailableSlots?.some((slotItem: any) => {
              if (slotItem.day !== targetDay) return false;
              return slotItem.slot >= sessionSlot && slotItem.slot < sessionSlot + sessionDur;
            });
            if (isUnavailable) return false;

            // Must not clash with any session currently scheduled for this candidate
            const hasClash = timetable.sessions.some((otherSession: any) => {
              if (otherSession._id?.toString() === s._id?.toString()) return false;
              const otherEduId = (otherSession.educatorId?._id ?? otherSession.educatorId)?.toString();
              if (otherEduId !== cand._id.toString()) return false;
              const oDay = otherSession.day ?? otherSession.dayOfWeek;
              if (oDay !== targetDay) return false;
              const oSlot = otherSession.slot ?? otherSession.startSlotIndex ?? 0;
              const oDur = otherSession.duration ?? otherSession.durationSlots ?? 1;
              return sessionSlot < oSlot + oDur && oSlot < sessionSlot + sessionDur;
            });
            if (hasClash) return false;

            // Daily hour cap check
            const currentDailyHours = timetable.sessions
              .filter((other: any) => {
                if (other._id?.toString() === s._id?.toString()) return false;
                const otherEduId = (other.educatorId?._id ?? other.educatorId)?.toString();
                if (otherEduId !== cand._id.toString()) return false;
                return (other.day ?? other.dayOfWeek) === targetDay;
              })
              .reduce((acc: number, curr: any) => acc + (curr.duration ?? curr.durationSlots ?? 1), 0);
            if (currentDailyHours + sessionDur > cand.maxHoursPerDay) return false;

            // Weekly hour cap check
            const currentWeeklyHours = timetable.sessions
              .filter((other: any) => {
                if (other._id?.toString() === s._id?.toString()) return false;
                const otherEduId = (other.educatorId?._id ?? other.educatorId)?.toString();
                return otherEduId === cand._id.toString();
              })
              .reduce((acc: number, curr: any) => acc + (curr.duration ?? curr.durationSlots ?? 1), 0);
            if (currentWeeklyHours + sessionDur > cand.maxHoursPerWeek) return false;

            return true;
          });

          if (qualifiedCandidates.length > 0) {
            // Sort by lowest daily load on this day
            qualifiedCandidates.sort((a, b) => {
              const aLoad = timetable.sessions.filter(
                (o: any) =>
                  (o.educatorId?._id ?? o.educatorId)?.toString() === a._id.toString() &&
                  (o.day ?? o.dayOfWeek) === targetDay
              ).length;
              const bLoad = timetable.sessions.filter(
                (o: any) =>
                  (o.educatorId?._id ?? o.educatorId)?.toString() === b._id.toString() &&
                  (o.day ?? o.dayOfWeek) === targetDay
              ).length;
              return aLoad - bLoad;
            });

            const chosen = qualifiedCandidates[0];
            s.educatorId = chosen._id;
            reassignments.push({
              sessionId: s._id?.toString() || s.id,
              day: targetDay,
              dayOfWeek: targetDay,
              slot: sessionSlot,
              slotIndex: sessionSlot,
              duration: sessionDur,
              courseId: courseIdStr,
              type: 'FACULTY_SUBSTITUTION',
              originalEducatorId: targetEducator._id.toString(),
              originalEducatorName: targetEducator.name,
              replacementEducatorId: chosen._id.toString(),
              replacementEducatorName: chosen.name,
              replacementEducatorCode: chosen.employeeCode,
            });
          } else {
            unresolved.push({
              sessionId: s._id?.toString() || s.id,
              day: targetDay,
              dayOfWeek: targetDay,
              slot: sessionSlot,
              slotIndex: sessionSlot,
              courseId: courseIdStr,
              reason: 'No qualified replacement educator available within hour caps and schedule bounds',
            });
          }
        }
      } else {
        const affectedCourseIds = [
          ...new Set(
            affectedSessions
              .map((s: any) => (s.courseId?._id ?? s.courseId)?.toString())
              .filter(Boolean)
          ),
        ];
        const [allVenues, allVenueTypes, affectedCourses] = await Promise.all([
          Venue.find({ _id: { $ne: targetVenue._id } }),
          VenueType.find({}),
          Course.find({ _id: { $in: affectedCourseIds } }),
        ]);
        const venueTypeMap = new Map(allVenueTypes.map((vt) => [vt._id.toString(), vt]));
        const targetVenueTypeId = (targetVenue.venueTypeId?._id ?? targetVenue.venueTypeId)?.toString() || '';
        const targetVenueType = venueTypeMap.get(targetVenueTypeId);
        const affectedCourseMap = new Map(affectedCourses.map((c) => [c._id.toString(), c]));

        for (const s of affectedSessions) {
          const sessionSlot = s.slot ?? s.startSlotIndex ?? 0;
          const sessionDur = s.duration ?? s.durationSlots ?? 1;
          const sessionCourseId = (s.courseId?._id ?? s.courseId)?.toString() || '';
          const courseDoc = sessionCourseId ? affectedCourseMap.get(sessionCourseId) : null;
          const isPractical = s.sessionType === 'PRACTICAL';
          const courseRequiresSpecialized = Boolean(
            courseDoc?.requiredVenueTypeId &&
              venueTypeMap.get((courseDoc.requiredVenueTypeId?._id ?? courseDoc.requiredVenueTypeId)?.toString())?.isSpecialized
          );

          let sessionHeadcount = targetVenue.capacity;
          if (s.studentGroupId) {
            const grp = await StudentGroup.findById(s.studentGroupId);
            if (grp) sessionHeadcount = grp.headcount;
          } else if (s.cohortId) {
            const cohortDoc = await Cohort.findById(s.cohortId);
            if (cohortDoc) {
              const isLab = isPractical || sessionDur > 1 || targetVenue.code.startsWith('LAB');
              sessionHeadcount = isLab ? Math.ceil(cohortDoc.headcount / 2) : cohortDoc.headcount;
            }
          }
          const requiredCapacity = Math.min(sessionHeadcount, targetVenue.capacity);

          const suitableVenues = allVenues.filter((cand) => {
            if (cand.capacity < requiredCapacity) return false;

            const candVenueTypeId = (cand.venueTypeId?._id ?? cand.venueTypeId)?.toString() || '';
            const sameVenueType = candVenueTypeId === targetVenueTypeId;
            const candVenueType = venueTypeMap.get(candVenueTypeId);
            const allowGenericSpare =
              Boolean(cand.isSpare) &&
              !candVenueType?.isSpecialized &&
              !isPractical &&
              (!targetVenueType?.isSpecialized || !courseRequiresSpecialized);

            if (!sameVenueType && !allowGenericSpare) return false;

            const isUnavailable = cand.unavailableSlots?.some((slotItem: any) => {
              if (slotItem.day !== targetDay) return false;
              return slotItem.slot >= sessionSlot && slotItem.slot < sessionSlot + sessionDur;
            });
            if (isUnavailable) return false;

            const hasClash = timetable.sessions.some((otherSession: any) => {
              if (otherSession._id?.toString() === s._id?.toString()) return false;
              const otherVenueId = (otherSession.venueId?._id ?? otherSession.venueId)?.toString();
              if (otherVenueId !== cand._id.toString()) return false;
              const oDay = otherSession.day ?? otherSession.dayOfWeek;
              if (oDay !== targetDay) return false;
              const oSlot = otherSession.slot ?? otherSession.startSlotIndex ?? 0;
              const oDur = otherSession.duration ?? otherSession.durationSlots ?? 1;
              return sessionSlot < oSlot + oDur && oSlot < sessionSlot + sessionDur;
            });
            if (hasClash) return false;

            return true;
          });

          if (suitableVenues.length > 0) {
            // Prioritize: (0) Spare venue of exact same type, (1) Spare non-specialized backup, (2) Regular idle venue of exact same type
            suitableVenues.sort((a, b) => {
              const aTypeId = (a.venueTypeId?._id ?? a.venueTypeId)?.toString() || '';
              const bTypeId = (b.venueTypeId?._id ?? b.venueTypeId)?.toString() || '';
              const aSameType = aTypeId === targetVenueTypeId;
              const bSameType = bTypeId === targetVenueTypeId;
              const aTier = a.isSpare ? (aSameType ? 0 : 1) : 2;
              const bTier = b.isSpare ? (bSameType ? 0 : 1) : 2;
              if (aTier !== bTier) return aTier - bTier;
              return a.capacity - b.capacity;
            });
            const chosenVenue = suitableVenues[0];
            s.venueId = chosenVenue._id;
            reassignments.push({
              sessionId: s._id?.toString() || s.id,
              day: targetDay,
              dayOfWeek: targetDay,
              slot: sessionSlot,
              slotIndex: sessionSlot,
              duration: sessionDur,
              courseId: sessionCourseId,
              type: 'VENUE_RELOCATION',
              originalVenueId: targetVenue._id.toString(),
              originalVenueCode: targetVenue.code,
              originalVenueName: targetVenue.name,
              replacementVenueId: chosenVenue._id.toString(),
              replacementVenueCode: chosenVenue.code,
              replacementVenueName: chosenVenue.name,
              replacementVenueIsSpare: Boolean(chosenVenue.isSpare),
              reason: chosenVenue.isSpare
                ? 'Relocated to designated spare/backup venue'
                : 'Relocated to available compatible venue',
            });
          } else {
            unresolved.push({
              sessionId: s._id?.toString() || s.id,
              day: targetDay,
              dayOfWeek: targetDay,
              slot: sessionSlot,
              slotIndex: sessionSlot,
              courseId: sessionCourseId,
              reason: 'No available alternative or spare venue matching facility type and capacity',
            });
          }
        }
      }

      // Populate course and cohort metadata on reassignments & unresolved
      const relCourseIds = [...new Set([...reassignments, ...unresolved].map((r) => r.courseId).filter(Boolean))];
      const relCourses = await Course.find({ _id: { $in: relCourseIds } });
      const relCourseMap = new Map(relCourses.map((c) => [c._id.toString(), c]));

      const sessionCohortMap = new Map(
        timetable.sessions.map((sess: any) => [
          sess._id?.toString() || sess.id,
          (sess.cohortId?._id ?? sess.cohortId)?.toString(),
        ])
      );
      const relCohortIds = [
        ...new Set([...reassignments, ...unresolved].map((r) => sessionCohortMap.get(r.sessionId)).filter(Boolean)),
      ];
      const relCohorts = await Cohort.find({ _id: { $in: relCohortIds } });
      const relCohortMap = new Map(relCohorts.map((co) => [co._id.toString(), co]));

      for (const r of reassignments) {
        const c = relCourseMap.get(r.courseId);
        const coId = sessionCohortMap.get(r.sessionId);
        const co = coId ? relCohortMap.get(coId) : null;
        r.courseCode = c?.code || 'CRS';
        r.courseName = c?.name || 'Course';
        r.cohortId = coId || '';
        r.cohortCode = co?.code || 'COHORT';
        r.cohortName = co?.name || co?.code || 'Cohort';
      }

      for (const u of unresolved) {
        const c = relCourseMap.get(u.courseId);
        const coId = sessionCohortMap.get(u.sessionId);
        const co = coId ? relCohortMap.get(coId) : null;
        u.courseCode = c?.code || 'CRS';
        u.courseName = c?.name || 'Course';
        u.cohortId = coId || '';
        u.cohortCode = co?.code || 'COHORT';
        u.cohortName = co?.name || co?.code || 'Cohort';
      }

      // If ANY affected session could not be resolved, reject with RFC 7807 422
      if (unresolved.length > 0) {
        return res.status(422).json({
          type: 'https://chronosai.internal/errors/disruption-infeasible',
          title: 'Disruption Recovery Infeasible',
          status: 422,
          detail: `No qualified replacement found for ${unresolved.length} disrupted session(s).`,
          affectedCount: affectedSessions.length,
          reassignedCount: 0,
          unresolvedSessions: unresolved,
          instance: req.originalUrl,
        });
      }

      if (!isDryRun) {
        timetable.markModified('sessions');
        timetable.version = (timetable.version || 1) + 1;
        await timetable.save();
        await syncSlotsForTimetable(timetable, config.REDIS_URL);

        await recordAuditLog({
          institutionId: timetable.institutionId,
          userId: req.user?.userId,
          action: 'SESSION_OVERRIDE',
          resourceType: 'Timetable',
          resourceId: timetable._id.toString(),
          diff: {
            scenarioType: scenario,
            day: targetDay,
            slot: targetSlot,
            affectedCount: affectedSessions.length,
            reassignedCount: reassignments.length,
            version: timetable.version,
          },
          req,
        });
      }

      const populated = await populateTimetableDoc(timetable);
      const totalSessions = timetable.sessions.length;
      const affectedCount = affectedSessions.length;
      const reassignedCount = reassignments.length;
      const unaffectedCount = totalSessions - affectedCount;
      const retainedPercentage = totalSessions > 0
        ? Number((((unaffectedCount + reassignedCount) / totalSessions) * 100).toFixed(1))
        : 100;

      return res.status(200).json({
        success: true,
        dryRun: isDryRun,
        message: `Disruption resolved: ${reassignedCount} of ${affectedCount} session(s) reassigned successfully`,
        scenario,
        affectedCount,
        reassignedCount,
        retainedPercentage,
        reassignments,
        unresolvedSessions: unresolved,
        timetable: populated,
      });
    },

    /**
     * PATCH /api/timetables/:id/override
     * Manual Override for All Restrictions (bypasses educator availability, room capacity,
     * max teaching hours, break straddling, collision blocks, or HOD constraints).
     */
    overrideSession: async (req: Request, res: Response) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!id || !Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Timetable ID',
          status: 400,
          detail: `ID '${id}' is not a valid ObjectId`,
          instance: req.originalUrl,
        });
      }

      const timetable = await Timetable.findById(id);
      if (!timetable) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${id}' does not exist or belongs to another institution.`,
          instance: req.originalUrl,
        });
      }

      const parsed = SessionOverrideRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Override Request',
          status: 400,
          detail: parsed.error.issues.map((i) => i.message).join('; '),
          errors: parsed.error.flatten(),
          instance: req.originalUrl,
        });
      }

      const {
        sessionId,
        day,
        slot,
        duration,
        educatorId,
        venueId,
        manualOverride,
        overrideReason,
        overriddenRestrictions,
        clearOverride,
      } = parsed.data;

      const session = timetable.sessions.find(
        (s: any) => (s._id?.toString() || s.id) === sessionId
      );

      if (!session) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Session Not Found',
          status: 404,
          detail: `Session '${sessionId}' not found in timetable '${id}'`,
          instance: req.originalUrl,
        });
      }

      // Handle clearing manual override
      if (clearOverride) {
        session.isOverridden = false;
        session.overrideReason = '';
        session.overriddenRestrictions = [];
        timetable.markModified('sessions');
        timetable.version = (timetable.version || 1) + 1;
        await timetable.save();
        await syncSlotsForTimetable(timetable, config.REDIS_URL);

        await recordAuditLog({
          institutionId: timetable.institutionId,
          userId: req.user?.userId,
          action: 'SESSION_OVERRIDE',
          resourceType: 'Timetable',
          resourceId: timetable._id.toString(),
          diff: {
            sessionId,
            clearOverride: true,
            version: timetable.version,
          },
          req,
        });

        const populated = await populateTimetableDoc(timetable);
        return res.status(200).json({
          message: 'Manual override cleared successfully',
          timetable: populated,
        });
      }

      const targetDay = day !== undefined ? Number(day) : (session.day ?? session.dayOfWeek ?? 1);
      const targetSlot = slot !== undefined ? Number(slot) : (session.slot ?? session.startSlotIndex ?? 0);
      const targetDuration = duration !== undefined ? Number(duration) : (session.duration ?? session.durationSlots ?? 1);

      let targetEducator: any = null;
      if (educatorId) {
        if (Types.ObjectId.isValid(educatorId)) {
          targetEducator = await Educator.findById(educatorId);
        }
        if (!targetEducator) {
          targetEducator = await Educator.findOne({
            $or: [{ employeeCode: educatorId }, { name: educatorId }],
          });
        }
        if (!targetEducator) {
          return res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'Educator Not Found',
            status: 404,
            detail: `Educator '${educatorId}' could not be found`,
            instance: req.originalUrl,
          });
        }
      }

      let targetVenue: any = null;
      if (venueId) {
        if (Types.ObjectId.isValid(venueId)) {
          targetVenue = await Venue.findById(venueId);
        }
        if (!targetVenue) {
          targetVenue = await Venue.findOne({
            $or: [{ code: venueId }, { name: venueId }],
          });
        }
        if (!targetVenue) {
          return res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'Venue Not Found',
            status: 404,
            detail: `Venue '${venueId}' could not be found`,
            instance: req.originalUrl,
          });
        }
      }

      const effectiveEducatorId = targetEducator ? targetEducator._id : (session.educatorId?._id ?? session.educatorId);
      const effectiveVenueId = targetVenue ? targetVenue._id : (session.venueId?._id ?? session.venueId);
      const isOverrideEnabled = manualOverride !== undefined ? Boolean(manualOverride) : true;

      // Determine if collision double-booking restriction is bypassed
      const bypassCollisions = isOverrideEnabled && (
        !overriddenRestrictions ||
        overriddenRestrictions.length === 0 ||
        overriddenRestrictions.includes('COLLISION_DOUBLE_BOOKING')
      );

      // Check for hard collisions unless collision bypass is granted
      if (!bypassCollisions) {
        const conflicts: string[] = [];

        // 1. Educator collision
        const educatorClash = timetable.sessions.some((other: any) => {
          if ((other._id?.toString() || other.id) === sessionId) return false;
          if (other.isOverridden) return false;
          const otherEdu = (other.educatorId?._id ?? other.educatorId)?.toString();
          if (otherEdu !== effectiveEducatorId.toString()) return false;
          const oDay = other.day ?? other.dayOfWeek ?? 1;
          if (oDay !== targetDay) return false;
          const oSlot = other.slot ?? other.startSlotIndex ?? 0;
          const oDur = other.duration ?? other.durationSlots ?? 1;
          return targetSlot < oSlot + oDur && oSlot < targetSlot + targetDuration;
        });
        if (educatorClash) {
          conflicts.push(`Educator has another assigned class on day ${targetDay} at slot ${targetSlot}`);
        }

        // 2. Venue collision
        const venueClash = timetable.sessions.some((other: any) => {
          if ((other._id?.toString() || other.id) === sessionId) return false;
          if (other.isOverridden) return false;
          const otherVen = (other.venueId?._id ?? other.venueId)?.toString();
          if (otherVen !== effectiveVenueId.toString()) return false;
          const oDay = other.day ?? other.dayOfWeek ?? 1;
          if (oDay !== targetDay) return false;
          const oSlot = other.slot ?? other.startSlotIndex ?? 0;
          const oDur = other.duration ?? other.durationSlots ?? 1;
          return targetSlot < oSlot + oDur && oSlot < targetSlot + targetDuration;
        });
        if (venueClash) {
          conflicts.push(`Venue has another assigned class on day ${targetDay} at slot ${targetSlot}`);
        }

        // 3. Cohort collision
        const sessionCohortId = (session.cohortId?._id ?? session.cohortId)?.toString();
        const cohortClash = timetable.sessions.some((other: any) => {
          if ((other._id?.toString() || other.id) === sessionId) return false;
          if (other.isOverridden) return false;
          const otherCoh = (other.cohortId?._id ?? other.cohortId)?.toString();
          if (otherCoh !== sessionCohortId) return false;
          const oDay = other.day ?? other.dayOfWeek ?? 1;
          if (oDay !== targetDay) return false;
          const oSlot = other.slot ?? other.startSlotIndex ?? 0;
          const oDur = other.duration ?? other.durationSlots ?? 1;
          return targetSlot < oSlot + oDur && oSlot < targetSlot + targetDuration;
        });
        if (cohortClash) {
          conflicts.push(`Cohort has another concurrent class on day ${targetDay} at slot ${targetSlot}`);
        }

        if (conflicts.length > 0) {
          return res.status(409).json({
            type: 'https://chronosai.internal/errors/schedule-conflict',
            title: 'Schedule Conflict Detected',
            status: 409,
            detail: `Cannot apply adjustment without manual override for collisions: ${conflicts.join('; ')}`,
            conflicts,
            instance: req.originalUrl,
          });
        }
      }

      // Apply adjustment (bypassing specified restrictions)
      session.day = targetDay;
      session.dayOfWeek = targetDay;
      session.slot = targetSlot;
      session.startSlotIndex = targetSlot;
      session.duration = targetDuration;
      session.durationSlots = targetDuration;
      if (targetEducator) {
        session.educatorId = targetEducator._id;
      }
      if (targetVenue) {
        session.venueId = targetVenue._id;
      }
      session.isOverridden = isOverrideEnabled;
      session.overrideReason = overrideReason || (isOverrideEnabled ? 'Manual Administrator Override' : '');
      const resolvedRestrictions = isOverrideEnabled
        ? (overriddenRestrictions && overriddenRestrictions.length > 0
            ? overriddenRestrictions
            : [
                'COLLISION_DOUBLE_BOOKING',
                'VENUE_CAPACITY',
                'EDUCATOR_WORKLOAD_AVAILABILITY',
                'BREAK_RESTRICTIONS',
                'HOD_CONSTRAINTS',
              ])
        : [];
      session.overriddenRestrictions = resolvedRestrictions;
      session.overrideDetails = {
        overriddenAt: new Date(),
        overriddenBy: req.user?.userId,
        day: targetDay,
        slot: targetSlot,
        duration: targetDuration,
        manualOverride: isOverrideEnabled,
        overriddenRestrictions: resolvedRestrictions,
      };

      timetable.markModified('sessions');
      timetable.version = (timetable.version || 1) + 1;
      await timetable.save();
      await syncSlotsForTimetable(timetable, config.REDIS_URL);

      await recordAuditLog({
        institutionId: timetable.institutionId,
        userId: req.user?.userId,
        action: 'SESSION_OVERRIDE',
        resourceType: 'Timetable',
        resourceId: timetable._id.toString(),
        diff: {
          sessionId,
          type: 'MANUAL_RESTRICTION_OVERRIDE',
          manualOverride: isOverrideEnabled,
          overrideReason: session.overrideReason,
          overriddenRestrictions: resolvedRestrictions,
          targetDay,
          targetSlot,
          targetDuration,
          version: timetable.version,
        },
        req,
      });

      const populated = await populateTimetableDoc(timetable);
      return res.status(200).json({
        message: 'Session updated with manual override successfully',
        timetable: populated,
      });
    },

    /**
     * POST /api/timetables/:id/on-the-fly-adjustments
     * On-the-Fly Timetable Changes (Day-Specific / Live Class Adjustments).
     * Supports moving, swapping, ad-hoc teacher substitution, or rescheduling.
     */
    adjustDay: async (req: Request, res: Response) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!id || !Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Timetable ID',
          status: 400,
          detail: `ID '${id}' is not a valid ObjectId`,
          instance: req.originalUrl,
        });
      }

      const timetable = await Timetable.findById(id);
      if (!timetable) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${id}' does not exist or belongs to another institution.`,
          instance: req.originalUrl,
        });
      }

      const parsed = OnTheFlyAdjustmentRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Adjustment Request',
          status: 400,
          detail: parsed.error.issues.map((i) => i.message).join('; '),
          errors: parsed.error.flatten(),
          instance: req.originalUrl,
        });
      }

      const {
        targetDay,
        actionType = 'CUSTOM',
        adjustments = [],
        manualOverride = false,
        overrideReason = '',
        overriddenRestrictions,
        note = '',
        dryRun = false,
      } = parsed.data;

      const isOverrideEnabled = Boolean(manualOverride);

      // Handle SWAP action type specifically
      if (actionType === 'SWAP') {
        if (adjustments.length !== 2) {
          return res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Invalid Swap Request',
            status: 400,
            detail: 'SWAP action requires exactly two sessions in adjustments array',
            instance: req.originalUrl,
          });
        }

        const idA = adjustments[0].sessionId;
        const idB = adjustments[1].sessionId;
        const sessA = timetable.sessions.find((s: any) => (s._id?.toString() || s.id) === idA);
        const sessB = timetable.sessions.find((s: any) => (s._id?.toString() || s.id) === idB);

        if (!sessA || !sessB) {
          return res.status(404).json({
            type: 'https://chronosai.internal/errors/not-found',
            title: 'Session Not Found',
            status: 404,
            detail: 'One or both sessions to swap could not be found in timetable',
            instance: req.originalUrl,
          });
        }

        const aDay = sessA.day ?? sessA.dayOfWeek ?? 1;
        const aSlot = sessA.slot ?? sessA.startSlotIndex ?? 0;

        const bDay = sessB.day ?? sessB.dayOfWeek ?? 1;
        const bSlot = sessB.slot ?? sessB.startSlotIndex ?? 0;

        // Perform swap: swap slot and day, keep each session's own duration unless explicitly provided
        sessA.day = bDay;
        sessA.dayOfWeek = bDay;
        sessA.slot = bSlot;
        sessA.startSlotIndex = bSlot;
        if (adjustments[0].duration !== undefined) {
          sessA.duration = adjustments[0].duration;
          sessA.durationSlots = adjustments[0].duration;
        }

        sessB.day = aDay;
        sessB.dayOfWeek = aDay;
        sessB.slot = aSlot;
        sessB.startSlotIndex = aSlot;
        if (adjustments[1].duration !== undefined) {
          sessB.duration = adjustments[1].duration;
          sessB.durationSlots = adjustments[1].duration;
        }

        if (isOverrideEnabled) {
          sessA.isOverridden = true;
          sessA.overrideReason = overrideReason || `On-the-fly class swap on Day ${targetDay || bDay}`;
          sessB.isOverridden = true;
          sessB.overrideReason = overrideReason || `On-the-fly class swap on Day ${targetDay || aDay}`;
        }
      } else {
        // Individual session adjustments (MOVE, SUBSTITUTE, VENUE_RELOCATION, CUSTOM)
        for (const adj of adjustments) {
          const sess = timetable.sessions.find((s: any) => (s._id?.toString() || s.id) === adj.sessionId);
          if (!sess) {
            return res.status(404).json({
              type: 'https://chronosai.internal/errors/not-found',
              title: 'Session Not Found',
              status: 404,
              detail: `Session '${adj.sessionId}' not found in timetable`,
              instance: req.originalUrl,
            });
          }

          if (adj.day !== undefined) {
            sess.day = Number(adj.day);
            sess.dayOfWeek = Number(adj.day);
          }
          if (adj.slot !== undefined) {
            sess.slot = Number(adj.slot);
            sess.startSlotIndex = Number(adj.slot);
          }
          if (adj.duration !== undefined) {
            sess.duration = Number(adj.duration);
            sess.durationSlots = Number(adj.duration);
          }

          if (adj.educatorId) {
            let edu: any = null;
            if (Types.ObjectId.isValid(adj.educatorId)) {
              edu = await Educator.findById(adj.educatorId);
            }
            if (!edu) {
              edu = await Educator.findOne({
                $or: [{ employeeCode: adj.educatorId }, { name: adj.educatorId }],
              });
            }
            if (!edu) {
              return res.status(404).json({
                type: 'https://chronosai.internal/errors/not-found',
                title: 'Educator Not Found',
                status: 404,
                detail: `Educator '${adj.educatorId}' could not be found`,
                instance: req.originalUrl,
              });
            }
            sess.educatorId = edu._id;
          }

          if (adj.venueId) {
            let ven: any = null;
            if (Types.ObjectId.isValid(adj.venueId)) {
              ven = await Venue.findById(adj.venueId);
            }
            if (!ven) {
              ven = await Venue.findOne({
                $or: [{ code: adj.venueId }, { name: adj.venueId }],
              });
            }
            if (!ven) {
              return res.status(404).json({
                type: 'https://chronosai.internal/errors/not-found',
                title: 'Venue Not Found',
                status: 404,
                detail: `Venue '${adj.venueId}' could not be found`,
                instance: req.originalUrl,
              });
            }
            sess.venueId = ven._id;
          }

          if (isOverrideEnabled || adj.isOverridden) {
            sess.isOverridden = true;
            sess.overrideReason = overrideReason || adj.overrideReason || `On-the-fly ${actionType} adjustment on Day ${targetDay || sess.day}`;
            sess.overriddenRestrictions = adj.overriddenRestrictions || overriddenRestrictions || [
              'COLLISION_DOUBLE_BOOKING',
              'VENUE_CAPACITY',
              'EDUCATOR_WORKLOAD_AVAILABILITY',
              'BREAK_RESTRICTIONS',
              'HOD_CONSTRAINTS',
            ];
          }
        }
      }

      // Check whether any clash exists among updated sessions (scoping to adjusted sessions)
      const adjustedSessionIds = new Set(adjustments.map((a: any) => a.sessionId));
      const collisions: string[] = [];
      const checkedSessions = timetable.sessions;

      for (let i = 0; i < checkedSessions.length; i++) {
        const s1 = checkedSessions[i];
        const s1Id = s1._id?.toString() || s1.id;
        const s1Day = s1.day ?? s1.dayOfWeek ?? 1;
        const s1Slot = s1.slot ?? s1.startSlotIndex ?? 0;
        const s1Dur = s1.duration ?? s1.durationSlots ?? 1;
        const s1Edu = (s1.educatorId?._id ?? s1.educatorId)?.toString();
        const s1Ven = (s1.venueId?._id ?? s1.venueId)?.toString();
        const s1Coh = (s1.cohortId?._id ?? s1.cohortId)?.toString();

        for (let j = i + 1; j < checkedSessions.length; j++) {
          const s2 = checkedSessions[j];
          const s2Id = s2._id?.toString() || s2.id;

          // Only evaluate collisions where at least one session is part of this adjustment
          if (!adjustedSessionIds.has(s1Id) && !adjustedSessionIds.has(s2Id)) {
            continue;
          }

          // If a collision involves a session that has an existing approved manual override and is not being adjusted, ignore it
          if (s1.isOverridden && !adjustedSessionIds.has(s1Id)) {
            continue;
          }
          if (s2.isOverridden && !adjustedSessionIds.has(s2Id)) {
            continue;
          }

          const s2Day = s2.day ?? s2.dayOfWeek ?? 1;
          if (s1Day !== s2Day) continue;

          const s2Slot = s2.slot ?? s2.startSlotIndex ?? 0;
          const s2Dur = s2.duration ?? s2.durationSlots ?? 1;
          const overlap = s1Slot < s2Slot + s2Dur && s2Slot < s1Slot + s1Dur;
          if (!overlap) continue;

          const s2Edu = (s2.educatorId?._id ?? s2.educatorId)?.toString();
          const s2Ven = (s2.venueId?._id ?? s2.venueId)?.toString();
          const s2Coh = (s2.cohortId?._id ?? s2.cohortId)?.toString();

          if (s1Edu === s2Edu) {
            collisions.push(`Educator conflict at Day ${s1Day} Slot ${s1Slot}`);
          }
          if (s1Ven === s2Ven) {
            collisions.push(`Venue conflict at Day ${s1Day} Slot ${s1Slot}`);
          }
          if (s1Coh === s2Coh) {
            collisions.push(`Cohort conflict at Day ${s1Day} Slot ${s1Slot}`);
          }
        }
      }

      // Check whether collisions are allowed by granular override
      const bypassCollisions = isOverrideEnabled && (
        !overriddenRestrictions ||
        overriddenRestrictions.length === 0 ||
        overriddenRestrictions.includes('COLLISION_DOUBLE_BOOKING')
      );

      if (!bypassCollisions && collisions.length > 0) {
        if (dryRun) {
          return res.status(200).json({
            success: false,
            dryRun: true,
            hasClash: true,
            conflicts: collisions,
            message: 'Collisions detected. Manual override required to bypass restrictions.',
          });
        }
        return res.status(409).json({
          type: 'https://chronosai.internal/errors/schedule-conflict',
          title: 'Schedule Conflict Detected',
          status: 409,
          detail: `On-the-fly adjustment creates schedule conflicts: ${collisions.slice(0, 3).join('; ')}. Enable manual override for collisions to bypass.`,
          conflicts: collisions,
          instance: req.originalUrl,
        });
      }

      if (dryRun) {
        const preview = await populateTimetableDoc(timetable);
        return res.status(200).json({
          success: true,
          dryRun: true,
          hasClash: collisions.length > 0,
          bypassedByOverride: bypassCollisions && collisions.length > 0,
          conflicts: collisions,
          message:
            collisions.length > 0
              ? 'On-the-fly adjustments preview has collisions but permitted under manual override'
              : 'On-the-fly adjustments preview valid and conflict-free',
          timetable: preview,
          adjustedCount: adjustments.length,
        });
      }

      timetable.markModified('sessions');
      timetable.version = (timetable.version || 1) + 1;
      await timetable.save();
      await syncSlotsForTimetable(timetable, config.REDIS_URL);

      await recordAuditLog({
        institutionId: timetable.institutionId,
        userId: req.user?.userId,
        action: 'SESSION_OVERRIDE',
        resourceType: 'Timetable',
        resourceId: timetable._id.toString(),
        diff: {
          actionType,
          targetDay,
          adjustedCount: adjustments.length,
          manualOverride: isOverrideEnabled,
          overrideReason,
          overriddenRestrictions,
          note,
          version: timetable.version,
        },
        req,
      });

      const populated = await populateTimetableDoc(timetable);
      return res.status(200).json({
        success: true,
        dryRun: false,
        message: `On-the-fly timetable adjustments (${actionType}) applied successfully`,
        actionType,
        adjustedCount: adjustments.length,
        timetable: populated,
      });
    },

    /**
     * POST /api/timetables/:id/revert
     * Reverts timetable sessions to a previous snapshot, undoing teacher leaves, disruptions, or manual adjustments.
     */
    revert: async (req: Request, res: Response) => {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      if (!id || !Types.ObjectId.isValid(id)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Timetable ID',
          status: 400,
          detail: `ID '${id}' is not a valid ObjectId`,
          instance: req.originalUrl,
        });
      }

      const timetable = await Timetable.findById(id);
      if (!timetable) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${id}' does not exist or belongs to another institution.`,
          instance: req.originalUrl,
        });
      }

      const { sessions, actionName, reason } = req.body || {};
      if (!Array.isArray(sessions) || sessions.length === 0) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Missing Sessions to Revert',
          status: 400,
          detail: 'sessions array is required to revert timetable schedule state',
          instance: req.originalUrl,
        });
      }

      // Build maps of existing sessions and lookup tables
      const existingSessionMap = new Map(
        timetable.sessions.map((s: any) => [s._id.toString(), s])
      );

      const resolvedSessions = [];
      for (const s of sessions) {
        const sId = s._id?.toString() || s.id?.toString();
        const existing = sId ? existingSessionMap.get(sId) : null;

        // Resolve courseId
        let cId = s.rawCourseId || s.courseId?._id || s.courseId;
        if ((!cId || !Types.ObjectId.isValid(cId)) && existing) {
          cId = existing.courseId;
        }

        // Resolve cohortId
        let cohId = s.rawCohortId || s.cohortId?._id || s.cohortId;
        if ((!cohId || !Types.ObjectId.isValid(cohId)) && existing) {
          cohId = existing.cohortId;
        }

        // Resolve educatorId
        let eduId = s.rawEducatorId || s.educatorId?._id || s.educatorId;
        if (eduId && !Types.ObjectId.isValid(eduId)) {
          const eduDoc = await Educator.findOne({
            institutionId: timetable.institutionId,
            $or: [{ employeeCode: eduId }, { name: eduId }, { name: s.educatorName }],
          });
          if (eduDoc) eduId = eduDoc._id;
          else if (existing) eduId = existing.educatorId;
        } else if (!eduId && existing) {
          eduId = existing.educatorId;
        }

        // Resolve venueId
        let venId = s.rawVenueId || s.venueId?._id || s.venueId;
        if (venId && !Types.ObjectId.isValid(venId)) {
          const venDoc = await Venue.findOne({
            institutionId: timetable.institutionId,
            $or: [{ code: venId }, { name: venId }, { name: s.venueName }],
          });
          if (venDoc) venId = venDoc._id;
          else if (existing) venId = existing.venueId;
        } else if (!venId && existing) {
          venId = existing.venueId;
        }

        const resolvedDay = Number(s.day ?? s.dayOfWeek ?? (existing ? existing.day : 1));
        const resolvedSlot = Number(s.slot ?? s.startSlot ?? s.startSlotIndex ?? (existing ? existing.slot : 0));
        const resolvedDuration = Number(s.duration ?? s.durationSlots ?? (existing ? existing.duration : 1));
        const rawOfferingId = s.courseOfferingId?._id || s.courseOfferingId || existing?.courseOfferingId;
        const rawGroupId = s.studentGroupId?._id || s.studentGroupId || existing?.studentGroupId;

        resolvedSessions.push({
          _id: sId && Types.ObjectId.isValid(sId) ? new Types.ObjectId(sId) : (existing ? existing._id : new Types.ObjectId()),
          courseOfferingId: rawOfferingId && Types.ObjectId.isValid(rawOfferingId) ? new Types.ObjectId(rawOfferingId) : undefined,
          courseId: cId ? (Types.ObjectId.isValid(cId) ? new Types.ObjectId(cId) : cId) : undefined,
          cohortId: cohId ? (Types.ObjectId.isValid(cohId) ? new Types.ObjectId(cohId) : cohId) : undefined,
          educatorId: eduId ? (Types.ObjectId.isValid(eduId) ? new Types.ObjectId(eduId) : eduId) : undefined,
          venueId: venId ? (Types.ObjectId.isValid(venId) ? new Types.ObjectId(venId) : venId) : undefined,
          studentGroupId: rawGroupId && Types.ObjectId.isValid(rawGroupId) ? new Types.ObjectId(rawGroupId) : undefined,
          day: resolvedDay,
          slot: resolvedSlot,
          duration: resolvedDuration,
          dayOfWeek: resolvedDay,
          startSlotIndex: resolvedSlot,
          durationSlots: resolvedDuration,
          sessionType: s.sessionType || (existing ? existing.sessionType : 'LECTURE'),
          status: s.status || (existing ? existing.status : 'SCHEDULED'),
          isOverridden: Boolean(s.isOverridden),
          overrideReason: s.overrideReason || '',
          overriddenRestrictions: s.overriddenRestrictions || [],
          overrideDetails: s.overrideDetails,
        });
      }

      timetable.sessions = resolvedSessions as any;

      timetable.markModified('sessions');
      timetable.version = (timetable.version || 1) + 1;
      await timetable.save();
      await syncSlotsForTimetable(timetable, config.REDIS_URL);

      await recordAuditLog({
        institutionId: timetable.institutionId,
        userId: req.user?.userId,
        action: 'SESSION_OVERRIDE',
        resourceType: 'Timetable',
        resourceId: timetable._id.toString(),
        diff: {
          revertedAction: actionName || 'Calculation / Disruption Reversion',
          reason: reason || 'User requested undo of applied calculations',
          version: timetable.version,
          sessionCount: timetable.sessions.length,
        },
        req,
      });

      const populated = await populateTimetableDoc(timetable);
      return res.status(200).json({
        success: true,
        message: `Timetable successfully reverted: ${actionName || 'Undo calculation'}`,
        timetable: populated,
      });
    },
  };
}
