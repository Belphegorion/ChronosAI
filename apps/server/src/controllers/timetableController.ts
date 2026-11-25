import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { Timetable, Course, Educator, Venue, VenueType, Cohort, StudentGroup, User } from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { buildSolveRequest } from '../solver/solveRequestBuilder.js';
import {
  solveAndPersistTimetable,
  SolverInfeasibleError,
  SolverConnectionError,
  SolverTimeoutError,
} from '../solver/timetableSolverAdapter.js';
import { recordAuditLog } from '../utils/auditLogger.js';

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
        const populatedTimetable = await populateTimetableDoc(timetable);

        await recordAuditLog({
          institutionId,
          userId: req.user?.userId,
          action: 'SOLVE_TRIGGERED',
          resourceType: 'Timetable',
          resourceId: timetable._id?.toString(),
          diff: { academicYear, term, status: timetable.status },
          req,
        });

        return res.status(201).json({
          message: 'Timetable solved and draft saved successfully',
          timetable: populatedTimetable,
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
  };
}
