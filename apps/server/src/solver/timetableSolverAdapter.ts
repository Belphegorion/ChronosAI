import { Types } from 'mongoose';
import type { SolveRequestPayload, SolveResult } from '@chronosai/shared-types';
import { Timetable, type ITimetableDocument, type ITimetableSession } from '../models/Timetable.js';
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

/**
 * Executes solving against the solver microservice and persists the generated
 * draft timetable document with tenant isolation.
 */
export async function solveAndPersistTimetable(
  payload: SolveRequestPayload,
  solverUrl: string
): Promise<{ timetable: ITimetableDocument; result: SolveResult }> {
  const result = await dispatchSolveRequest(payload, solverUrl);

  if (result.status === 'INFEASIBLE') {
    const explanation =
      result.musExplanation ||
      'Mathematical conflict detected: curriculum constraints, faculty workload caps, or venue capacity cannot be reconciled.';
    const conflictingIds =
      (result as any).conflictingRuleIds || result.musCoreRuleIds || [];
    throw new SolverInfeasibleError(explanation, conflictingIds);
  }

  if (result.status === 'TIMEOUT') {
    throw new SolverTimeoutError(
      result.musExplanation || 'Solver reached the configured time limit without finding a feasible timetable.'
    );
  }

  // Create offering lookup to ensure courseId is mapped if needed
  const offeringCourseMap = new Map<string, string>();
  for (const off of payload.offerings) {
    offeringCourseMap.set(off.id, off.courseId);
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
      sessionType: s.sessionType || (duration > 1 || s.studentGroupId ? 'PRACTICAL' : 'LECTURE'),
    };
  });

  // Persist timetable within active tenant context
  return TenantContext.run(payload.institutionId, async () => {
    // Determine latest version for this academic year & term
    const latestDraft = await Timetable.findOne({
      academicYear: payload.academicYear,
      term: payload.term,
    }).sort({ version: -1 });

    const nextVersion = latestDraft ? latestDraft.version + 1 : 1;

    const timetable = new Timetable({
      institutionId: new Types.ObjectId(payload.institutionId),
      academicYear: payload.academicYear,
      term: payload.term,
      status: 'DRAFT',
      version: nextVersion,
      sessions,
      metrics: {
        solverStatus: result.status,
        solveTimeMs: result.solveTimeMs,
        objectiveValue: result.objectiveValue ?? 0,
        gapPercent: result.gapPercent ?? 0,
      },
    });

    await timetable.save();

    return { timetable, result };
  });
}
