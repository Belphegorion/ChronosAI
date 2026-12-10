import { createHash } from 'crypto';
import { Types } from 'mongoose';
import type { SolveRequestPayload, SolveResult } from '@chronosai/shared-types';
import { Timetable, type ITimetableDocument, type ITimetableSession } from '../models/Timetable.js';
import { AcademicYear } from '../models/AcademicYear.js';
import { Term } from '../models/Term.js';
import { GenerationRun, type GenerationRunStatus } from '../models/GenerationRun.js';
import { syncTimetableSlots } from '../models/TimetableSlot.js';
import { TenantContext } from '../tenancy/tenantContext.js';

export class SolverInfeasibleError extends Error {
  public readonly status = 422;
  public readonly type = 'https://chronosai.internal/errors/solver-infeasible';
  public readonly title = 'Timetable Solver Infeasible';
  public readonly musExplanation: string;
  public readonly conflictingRuleIds: string[];

  constructor(musExplanation: string, conflictingRuleIds: string[] = []) {
    super(musExplanation);
    this.name = 'SolverInfeasibleError';
    this.musExplanation = musExplanation;
    this.conflictingRuleIds = conflictingRuleIds;
  }
}

export class SolverConnectionError extends Error {
  public readonly status = 503;
  public readonly type = 'https://chronosai.internal/errors/solver-unavailable';
  public readonly title = 'Solver Service Unavailable';

  constructor(message: string) {
    super(message);
    this.name = 'SolverConnectionError';
  }
}

export class SolverTimeoutError extends Error {
  public readonly status = 504;
  public readonly type = 'https://chronosai.internal/errors/solver-timeout';
  public readonly title = 'Solver Gateway Timeout';

  constructor(message = 'Solver execution exceeded configured time threshold') {
    super(message);
    this.name = 'SolverTimeoutError';
  }
}

/**
 * Dispatches a validated solve payload to the Python CP-SAT solver microservice
 * with timeout handling and retry resilience.
 */
export async function dispatchSolveRequest(
  payload: SolveRequestPayload,
  solverUrl: string,
  maxRetries = 2
): Promise<SolveResult> {
  const url = `${solverUrl.replace(/\/+$/, '')}/solve`;
  const timeLimitSeconds = payload.solveOptions?.timeLimitSeconds ?? 30;
  const timeoutMs = (timeLimitSeconds + 10) * 1000;

  let lastError: any = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!response.ok) {
        const errorBody = await response.text();
        const err: any = new Error(`Solver service responded with HTTP ${response.status}: ${errorBody}`);
        err.status = response.status;
        // Do not retry 4xx client errors
        if (response.status >= 400 && response.status < 500) {
          throw err;
        }
        lastError = err;
        continue;
      }

      const result = (await response.json()) as SolveResult;
      return result;
    } catch (err: any) {
      lastError = err;
      if (err.name === 'AbortError') {
        throw new SolverTimeoutError(`Solver execution exceeded timeout threshold (${timeoutMs}ms)`);
      }
      if (err.status && err.status >= 400 && err.status < 500) {
        throw err;
      }
      // On connection errors (e.g. ECONNREFUSED), wait briefly before retry
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 300));
      }
    }
  }

  throw new SolverConnectionError(
    `Failed to communicate with solver service at ${solverUrl} after ${maxRetries} attempts: ${lastError?.message || 'Connection refused'}`
  );
}

export interface SolvePersistOptions {
  triggeredBy?: string;
  jobId?: string;
  cacheHit?: boolean;
  parentTimetableId?: string;
}

function stableSortValue(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(stableSortValue);
  if (val && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(val as Record<string, unknown>).sort()) {
      sorted[key] = stableSortValue((val as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return val;
}

export function computeSolvePayloadHash(payload: SolveRequestPayload): string {
  const { timetableId: _ignoredTimetableId, ...hashable } = payload as any;
  const canonical = JSON.stringify(stableSortValue(hashable));
  return createHash('sha256').update(canonical).digest('hex');
}

export function buildEntityCountsSnapshot(payload: SolveRequestPayload) {
  return {
    cohorts: payload.cohorts?.length ?? 0,
    studentGroups: payload.studentGroups?.length ?? 0,
    educators: payload.educators?.length ?? 0,
    venues: payload.venues?.length ?? 0,
    courses: payload.courses?.length ?? 0,
    offerings: payload.offerings?.length ?? 0,
    electiveBaskets: payload.electiveBaskets?.length ?? 0,
    hodRules: payload.hodRules?.length ?? 0,
  };
}

/**
 * Executes solving against the solver microservice and persists the generated
 * draft timetable document, normalized TimetableSlot rows, and an immutable
 * GenerationRun record with tenant isolation.
 */
export async function solveAndPersistTimetable(
  payload: SolveRequestPayload,
  solverUrl: string,
  options: SolvePersistOptions = {}
): Promise<{ timetable: ITimetableDocument; result: SolveResult; generationRunId: string }> {
  const inputHash = computeSolvePayloadHash(payload);
  const entityCountsSnapshot = buildEntityCountsSnapshot(payload);
  const solverParams = {
    timeLimitSeconds: payload.solveOptions?.timeLimitSeconds,
    searchWorkers: payload.solveOptions?.searchWorkers,
    randomSeed: payload.solveOptions?.randomSeed,
    relativeGapLimit: (payload.solveOptions as any)?.relativeGapLimit,
    softConstraintWeights: payload.softConstraintWeights as Record<string, number> | undefined,
    warmStartTimetableId: options.parentTimetableId,
    incrementalMode: Boolean((payload as any).fixedSessions?.length),
  };

  let result: SolveResult;
  try {
    result = await dispatchSolveRequest(payload, solverUrl);
  } catch (err: any) {
    const failedStatus: GenerationRunStatus =
      err instanceof SolverTimeoutError ? 'TIMEOUT' : 'FAILED';
    await TenantContext.run(payload.institutionId, async () => {
      await GenerationRun.create({
        institutionId: new Types.ObjectId(payload.institutionId),
        parentTimetableId:
          options.parentTimetableId && Types.ObjectId.isValid(options.parentTimetableId)
            ? new Types.ObjectId(options.parentTimetableId)
            : undefined,
        triggeredBy:
          options.triggeredBy && Types.ObjectId.isValid(options.triggeredBy)
            ? new Types.ObjectId(options.triggeredBy)
            : undefined,
        jobId: options.jobId,
        academicYear: payload.academicYear,
        term: payload.term,
        inputHash,
        status: failedStatus,
        timeConfigSnapshot: payload.timeConfig,
        constraintsSnapshot: payload.hodRules || [],
        entityCountsSnapshot,
        solverParams,
        metrics: {
          musExplanation: err?.message || 'Solver invocation error',
        },
        cacheHit: false,
        completedAt: new Date(),
      });
    }).catch(() => undefined);
    throw err;
  }

  return persistSolveResult(payload, result, options);
}

/**
 * Persists a completed SolveResult into Timetable, TimetableSlot, and GenerationRun records,
 * throwing typed domain errors if INFEASIBLE or TIMEOUT/FAILED.
 */
export async function persistSolveResult(
  payload: SolveRequestPayload,
  result: SolveResult,
  options: SolvePersistOptions = {}
): Promise<{ timetable: ITimetableDocument; result: SolveResult; generationRunId: string }> {
  const inputHash = computeSolvePayloadHash(payload);
  const entityCountsSnapshot = buildEntityCountsSnapshot(payload);
  const solverParams = {
    timeLimitSeconds: payload.solveOptions?.timeLimitSeconds,
    searchWorkers: payload.solveOptions?.searchWorkers,
    randomSeed: payload.solveOptions?.randomSeed,
    relativeGapLimit: (payload.solveOptions as any)?.relativeGapLimit,
    softConstraintWeights: payload.softConstraintWeights as Record<string, number> | undefined,
    warmStartTimetableId: options.parentTimetableId,
    incrementalMode: Boolean((payload as any).fixedSessions?.length),
  };

  if (result.status === 'INFEASIBLE') {
    const explanation =
      result.musExplanation ||
      'Mathematical conflict detected: curriculum constraints, faculty workload caps, or venue capacity cannot be reconciled.';
    const conflictingIds =
      (result as any).conflictingRuleIds || result.musCoreRuleIds || [];
    await TenantContext.run(payload.institutionId, async () => {
      await GenerationRun.create({
        institutionId: new Types.ObjectId(payload.institutionId),
        parentTimetableId:
          options.parentTimetableId && Types.ObjectId.isValid(options.parentTimetableId)
            ? new Types.ObjectId(options.parentTimetableId)
            : undefined,
        triggeredBy:
          options.triggeredBy && Types.ObjectId.isValid(options.triggeredBy)
            ? new Types.ObjectId(options.triggeredBy)
            : undefined,
        jobId: options.jobId,
        academicYear: payload.academicYear,
        term: payload.term,
        inputHash,
        status: 'INFEASIBLE',
        timeConfigSnapshot: payload.timeConfig,
        constraintsSnapshot: payload.hodRules || [],
        entityCountsSnapshot,
        solverParams,
        metrics: {
          solveTimeMs: result.solveTimeMs,
          objectiveValue: result.objectiveValue ?? 0,
          gapPercent: result.gapPercent ?? 0,
          musExplanation: explanation,
          conflictingRuleIds: conflictingIds,
        },
        cacheHit: Boolean(options.cacheHit),
        completedAt: new Date(),
      });
    }).catch(() => undefined);
    throw new SolverInfeasibleError(explanation, conflictingIds);
  }

  if (result.status !== 'OPTIMAL' && result.status !== 'FEASIBLE') {
    const errMsg =
      result.musExplanation ||
      (result.status === 'TIMEOUT'
        ? 'Solver reached the configured time limit without finding a feasible timetable.'
        : `Solver exited with status ${result.status} without finding a feasible timetable.`);
    await TenantContext.run(payload.institutionId, async () => {
      await GenerationRun.create({
        institutionId: new Types.ObjectId(payload.institutionId),
        parentTimetableId:
          options.parentTimetableId && Types.ObjectId.isValid(options.parentTimetableId)
            ? new Types.ObjectId(options.parentTimetableId)
            : undefined,
        triggeredBy:
          options.triggeredBy && Types.ObjectId.isValid(options.triggeredBy)
            ? new Types.ObjectId(options.triggeredBy)
            : undefined,
        jobId: options.jobId,
        academicYear: payload.academicYear,
        term: payload.term,
        inputHash,
        status: (result.status === 'TIMEOUT' ? 'TIMEOUT' : 'FAILED') as GenerationRunStatus,
        timeConfigSnapshot: payload.timeConfig,
        constraintsSnapshot: payload.hodRules || [],
        entityCountsSnapshot,
        solverParams,
        metrics: {
          solveTimeMs: result.solveTimeMs,
          musExplanation: errMsg,
        },
        cacheHit: Boolean(options.cacheHit),
        completedAt: new Date(),
      });
    }).catch(() => undefined);
    if (result.status === 'TIMEOUT') {
      throw new SolverTimeoutError(errMsg);
    }
    throw new SolverConnectionError(errMsg);
  }

  // Create offering lookup to ensure courseId and elective status are mapped cleanly
  const offeringCourseMap = new Map<string, string>();
  const electiveOfferingIds = new Set<string>();
  for (const off of payload.offerings) {
    offeringCourseMap.set(off.id, off.courseId);
    if (off.electiveBasketId) {
      electiveOfferingIds.add(off.id);
    }
  }

  // Map result sessions into Timetable schema subdocuments
  const sessions: ITimetableSession[] = (result.sessions || []).map((s: any) => {
    const day = s.dayOfWeek ?? s.day ?? 1;
    const slot = s.startSlotIndex ?? s.slot ?? 0;
    const duration = s.durationSlots ?? s.duration ?? 1;
    const courseIdStr = s.courseId || offeringCourseMap.get(s.courseOfferingId) || s.courseOfferingId;

    return {
      courseOfferingId: Types.ObjectId.isValid(s.courseOfferingId)
        ? new Types.ObjectId(s.courseOfferingId)
        : undefined,
      courseId: Types.ObjectId.isValid(courseIdStr)
        ? new Types.ObjectId(courseIdStr)
        : new Types.ObjectId(),
      cohortId: Types.ObjectId.isValid(s.cohortId)
        ? new Types.ObjectId(s.cohortId)
        : new Types.ObjectId(),
      educatorId: Types.ObjectId.isValid(s.educatorId)
        ? new Types.ObjectId(s.educatorId)
        : new Types.ObjectId(),
      venueId: Types.ObjectId.isValid(s.venueId)
        ? new Types.ObjectId(s.venueId)
        : new Types.ObjectId(),
      studentGroupId: s.studentGroupId && Types.ObjectId.isValid(s.studentGroupId)
        ? new Types.ObjectId(s.studentGroupId)
        : undefined,
      day,
      slot,
      duration,
      dayOfWeek: day,
      startSlotIndex: slot,
      durationSlots: duration,
      sessionType: (() => {
        const raw = String(s.sessionType || '').toUpperCase();
        if (raw === 'PRACTICAL' || raw === 'LAB') return 'PRACTICAL';
        if (raw === 'TUTORIAL') return 'TUTORIAL';
        if (raw === 'LECTURE' || raw === 'THEORY' || raw === 'ELECTIVE') return 'LECTURE';
        return duration > 1 || s.studentGroupId ? 'PRACTICAL' : 'LECTURE';
      })(),
    };
  });

  // Persist timetable, normalized slots, and immutable GenerationRun within active tenant context
  return TenantContext.run(payload.institutionId, async () => {
    const latestDraft = await Timetable.findOne({
      academicYear: payload.academicYear,
      term: payload.term,
    }).sort({ version: -1 });

    const nextVersion = latestDraft ? latestDraft.version + 1 : 1;
    const runId = new Types.ObjectId();

    const matchedAcademicYear =
      (await AcademicYear.findOne({ name: payload.academicYear }).select('_id').lean()) ||
      (await AcademicYear.findOne({ status: 'ACTIVE' }).select('_id').lean());
    const termFilter: Record<string, any> = {
      $or: [
        { code: payload.academicYear, type: payload.term },
        ...(matchedAcademicYear
          ? [{ academicYearId: matchedAcademicYear._id, status: 'ACTIVE', type: payload.term }]
          : []),
      ],
    };
    const matchedTerm = await Term.findOne(termFilter)
      .select('_id academicYearId')
      .lean();

    const timetable = new Timetable({
      institutionId: new Types.ObjectId(payload.institutionId),
      academicYear: payload.academicYear,
      term: payload.term,
      academicYearId: (matchedTerm as any)?.academicYearId || matchedAcademicYear?._id,
      termId: (matchedTerm as any)?._id,
      status: 'DRAFT',
      version: nextVersion,
      generationRunId: runId,
      parentTimetableId:
        options.parentTimetableId && Types.ObjectId.isValid(options.parentTimetableId)
          ? new Types.ObjectId(options.parentTimetableId)
          : undefined,
      sessions,
      metrics: {
        solverStatus: result.status,
        solveTimeMs: result.solveTimeMs,
        objectiveValue: result.objectiveValue ?? 0,
        gapPercent: result.gapPercent ?? 0,
      },
    });

    await timetable.save();
    await syncTimetableSlots(timetable, electiveOfferingIds);

    await GenerationRun.create({
      _id: runId,
      institutionId: new Types.ObjectId(payload.institutionId),
      timetableId: timetable._id,
      parentTimetableId: timetable.parentTimetableId,
      triggeredBy:
        options.triggeredBy && Types.ObjectId.isValid(options.triggeredBy)
          ? new Types.ObjectId(options.triggeredBy)
          : undefined,
      jobId: options.jobId,
      academicYear: payload.academicYear,
      term: payload.term,
      inputHash,
      status: result.status as GenerationRunStatus,
      timeConfigSnapshot: payload.timeConfig,
      constraintsSnapshot: payload.hodRules || [],
      entityCountsSnapshot,
      solverParams,
      metrics: {
        solveTimeMs: result.solveTimeMs,
        objectiveValue: result.objectiveValue ?? 0,
        gapPercent: result.gapPercent ?? 0,
      },
      cacheHit: Boolean(options.cacheHit),
      completedAt: new Date(),
    });

    return { timetable, result, generationRunId: runId.toString() };
  });
}
