import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { Timetable, Course, Educator, Venue, Cohort, User } from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { buildSolveRequest } from '../solver/solveRequestBuilder.js';
import {
  solveAndPersistTimetable,
  SolverInfeasibleError,
  SolverConnectionError,
  SolverTimeoutError,
} from '../solver/timetableSolverAdapter.js';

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
    const c = courseMap.get(s.courseId.toString());
    const e = educatorMap.get(s.educatorId.toString());
    const v = venueMap.get(s.venueId.toString());
    const co = cohortMap.get(s.cohortId.toString());

    return {
      ...s.toObject(),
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
        softConstraintWeights,
      } = req.body || {};

      try {
        const payload = await buildSolveRequest(institutionId, {
          academicYear,
          term,
          timeLimitSeconds: timeLimitSeconds ? Number(timeLimitSeconds) : undefined,
          searchWorkers: searchWorkers ? Number(searchWorkers) : undefined,
          softConstraintWeights,
        });

        const { timetable, result } = await solveAndPersistTimetable(payload, config.SOLVER_URL);

        return res.status(201).json({
          message: 'Timetable solved and draft saved successfully',
          timetable,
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

      return res.status(200).json({
        message: 'Timetable successfully published',
        timetable,
      });
    },
  };
}
