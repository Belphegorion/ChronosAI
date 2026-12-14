import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import {
  SolverJob,
  GenerationRun,
  Timetable,
  Institution,
  type ISolverJobDocument,
  type SolverJobStatus,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { buildSolveRequest } from '../solver/solveRequestBuilder.js';
import {
  computeSolvePayloadHash,
  dispatchSolveRequest,
  persistSolveResult,
  SolverConnectionError,
  SolverInfeasibleError,
  SolverTimeoutError,
} from '../solver/timetableSolverAdapter.js';
import { logger } from '../utils/logger.js';
import { recordAuditLog } from '../utils/auditLogger.js';
import type { SolveResult } from '@chronosai/shared-types';

const DEFAULT_SOLVER_URL = process.env.ASQUARE_SOLVER_URL || process.env.CHRONOS_SOLVER_URL || 'http://localhost:8000';
const MAX_GLOBAL_ACTIVE_SOLVES = Math.max(1, Number(process.env.SOLVER_MAX_CONCURRENT_JOBS || 4));
const MAX_TENANT_ACTIVE_SOLVES = Math.max(1, Number(process.env.SOLVER_MAX_TENANT_CONCURRENT || 2));
const MAX_TENANT_QUEUED_SOLVES = Math.max(1, Number(process.env.SOLVER_MAX_TENANT_QUEUED || 6));
const POLL_INTERVAL_MS = Math.max(100, Number(process.env.SOLVER_JOB_POLL_MS || 400));

export class JobQueueLimitError extends Error {
  status = 429;
  constructor(message: string) {
    super(message);
    this.name = 'JobQueueLimitError';
  }
}

export interface EnqueueSolveJobParams {
  institutionId: string;
  userId?: string;
  academicYear?: string;
  term?: string;
  timeLimitSeconds?: number;
  searchWorkers?: number;
  randomSeed?: number;
  relativeGapLimit?: number;
  incrementalMode?: boolean;
  stabilityWeight?: number;
  parentTimetableId?: string;
  fixedOfferingIds?: string[];
  softConstraintWeights?: {
    minimizeEducatorGaps?: number;
    balanceDailyLoad?: number;
    honorEducatorPreferences?: number;
  };
  idempotencyKey?: string;
  bypassCache?: boolean;
  solverUrl?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface SolveJobStreamEvent {
  jobId: string;
  status: SolverJobStatus;
  progress: number;
  phase: string;
  cacheHit?: boolean;
  timetableId?: string;
  generationRunId?: string;
  error?: ISolverJobDocument['error'];
  timestamp: string;
}

interface PendingJobPayload {
  params: EnqueueSolveJobParams;
  payload: Awaited<ReturnType<typeof buildSolveRequest>>;
  cancelRequested: boolean;
}

const jobEvents = new EventEmitter();
jobEvents.setMaxListeners(200);

const pendingPayloads = new Map<string, PendingJobPayload>();
const activeTimers = new Set<NodeJS.Timeout>();
let isShuttingDown = false;
let pumpScheduled = false;

function emitJobUpdate(job: {
  jobId: string;
  status: SolverJobStatus;
  progress: number;
  phase: string;
  cacheHit?: boolean;
  timetableId?: any;
  generationRunId?: any;
  error?: any;
}) {
  const payload: SolveJobStreamEvent = {
    jobId: job.jobId,
    status: job.status,
    progress: job.progress,
    phase: job.phase,
    cacheHit: job.cacheHit,
    timetableId: job.timetableId ? String(job.timetableId) : undefined,
    generationRunId: job.generationRunId ? String(job.generationRunId) : undefined,
    error: job.error,
    timestamp: new Date().toISOString(),
  };
  jobEvents.emit(`job:${job.jobId}`, payload);
}

export function subscribeSolveJobEvents(
  jobId: string,
  listener: (event: SolveJobStreamEvent) => void
): () => void {
  const channel = `job:${jobId}`;
  jobEvents.on(channel, listener);
  return () => {
    jobEvents.off(channel, listener);
  };
}

function schedulePump() {
  if (isShuttingDown || pumpScheduled) return;
  pumpScheduled = true;
  const timer = setTimeout(() => {
    activeTimers.delete(timer);
    pumpScheduled = false;
    void pumpSolverQueue();
  }, 10);
  timer.unref?.();
  activeTimers.add(timer);
}

export async function enqueueSolveJob(
  params: EnqueueSolveJobParams
): Promise<{ job: ISolverJobDocument; deduplicated: boolean; cacheHit: boolean }> {
  const { institutionId } = params;
  const trimmedKey = params.idempotencyKey?.trim() || undefined;

  return TenantContext.run(institutionId, async () => {
    // 1. Idempotency check
    if (trimmedKey) {
      const existing = await SolverJob.findOne({
        institutionId: new Types.ObjectId(institutionId),
        idempotencyKey: trimmedKey,
      });
      if (existing) {
        return {
          job: existing,
          deduplicated: true,
          cacheHit: Boolean(existing.cacheHit),
        };
      }
    }

    // 2. Enforce per-tenant queue depth limits (prevents runaway double-click DoS)
    const activeOrQueuedForTenant = await SolverJob.countDocuments({
      institutionId: new Types.ObjectId(institutionId),
      status: { $in: ['QUEUED', 'RUNNING'] },
    });
    if (activeOrQueuedForTenant >= MAX_TENANT_QUEUED_SOLVES) {
      throw new JobQueueLimitError(
        `Tenant solve queue limit (${MAX_TENANT_QUEUED_SOLVES}) exceeded. Please wait for active solves to complete or cancel an existing job.`
      );
    }

    // 3. Resolve institution academic metadata + build canonical solver payload
    const institution = await Institution.findById(institutionId, null, { skipTenantScoping: true }).lean();
    const academicYear = params.academicYear || (institution as any)?.academicYear || '2026-2027';
    const term = params.term || (institution as any)?.term || 'ODD';

    const payload = await buildSolveRequest(institutionId, {
      academicYear,
      term,
      timeLimitSeconds: params.timeLimitSeconds,
      searchWorkers: params.searchWorkers,
      randomSeed: params.randomSeed,
      relativeGapLimit: params.relativeGapLimit,
      incrementalMode: params.incrementalMode,
      stabilityWeight: params.stabilityWeight,
      parentTimetableId: params.parentTimetableId,
      fixedOfferingIds: params.fixedOfferingIds,
      softConstraintWeights: params.softConstraintWeights,
    });

    const inputHash = computeSolvePayloadHash(payload);
    const jobId = randomUUID();

    // 4. Deterministic payload result cache lookup (skip if incremental or bypassCache)
    if (!params.bypassCache) {
      const cachedRun = await GenerationRun.findOne({
        institutionId: new Types.ObjectId(institutionId),
        inputHash,
        status: { $in: ['OPTIMAL', 'FEASIBLE'] },
        timetableId: { $exists: true, $ne: null },
      })
        .sort({ completedAt: -1 })
        .lean();

      if (cachedRun && cachedRun.timetableId) {
        const linkedTimetable = await Timetable.findOne({
          _id: cachedRun.timetableId,
          status: { $ne: 'ARCHIVED' },
        })
          .select({ _id: 1 })
          .lean();

        if (linkedTimetable) {
          const cachedJob = await createJobDocSafe({
            jobId,
            institutionId: new Types.ObjectId(institutionId),
            requestedBy:
              params.userId && Types.ObjectId.isValid(params.userId)
                ? new Types.ObjectId(params.userId)
                : undefined,
            idempotencyKey: trimmedKey,
            inputHash,
            academicYear,
            term,
            status: 'SUCCEEDED',
            progress: 100,
            phase: 'CACHE_HIT',
            solverParams: {
              timeLimitSeconds: payload.solveOptions?.timeLimitSeconds,
              searchWorkers: payload.solveOptions?.searchWorkers,
              randomSeed: payload.solveOptions?.randomSeed,
              incrementalMode: Boolean(params.incrementalMode),
            },
            timetableId: cachedRun.timetableId,
            generationRunId: cachedRun._id,
            cacheHit: true,
            startedAt: new Date(),
            completedAt: new Date(),
          });

          emitJobUpdate(cachedJob);
          return { job: cachedJob, deduplicated: false, cacheHit: true };
        }
      }
    }

    // 5. Enqueue new solver job
    const job = await createJobDocSafe({
      jobId,
      institutionId: new Types.ObjectId(institutionId),
      requestedBy:
        params.userId && Types.ObjectId.isValid(params.userId)
          ? new Types.ObjectId(params.userId)
          : undefined,
      idempotencyKey: trimmedKey,
      inputHash,
      academicYear,
      term,
      status: 'QUEUED',
      progress: 5,
      phase: 'QUEUED',
      solverParams: {
        timeLimitSeconds: payload.solveOptions?.timeLimitSeconds,
        searchWorkers: payload.solveOptions?.searchWorkers,
        randomSeed: payload.solveOptions?.randomSeed,
        relativeGapLimit: (payload.solveOptions as any)?.relativeGapLimit,
        incrementalMode: Boolean(params.incrementalMode),
        parentTimetableId: params.parentTimetableId,
      },
      cacheHit: false,
    });

    // If an idempotency race resolved to an existing doc, return it cleanly
    if (job.jobId !== jobId) {
      return {
        job,
        deduplicated: true,
        cacheHit: Boolean(job.cacheHit),
      };
    }

    pendingPayloads.set(jobId, {
      params,
      payload,
      cancelRequested: false,
    });
    emitJobUpdate(job);
    schedulePump();

    return { job, deduplicated: false, cacheHit: false };
  });
}

async function createJobDocSafe(doc: Partial<ISolverJobDocument>): Promise<ISolverJobDocument> {
  try {
    return await SolverJob.create(doc);
  } catch (err: any) {
    if (err?.code === 11000 && doc.idempotencyKey && doc.institutionId) {
      const existing = await SolverJob.findOne({
        institutionId: doc.institutionId,
        idempotencyKey: doc.idempotencyKey,
      });
      if (existing) return existing;
    }
    throw err;
  }
}

export async function getSolveJobById(
  institutionId: string,
  jobId: string
): Promise<ISolverJobDocument | null> {
  return TenantContext.run(institutionId, async () => {
    return SolverJob.findOne({ jobId });
  });
}

export async function listSolveJobs(
  institutionId: string,
  limit = 20
): Promise<ISolverJobDocument[]> {
  return TenantContext.run(institutionId, async () => {
    return SolverJob.find({})
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(1, limit), 100));
  });
}

export async function cancelSolveJob(
  institutionId: string,
  jobId: string,
  solverUrl = DEFAULT_SOLVER_URL
): Promise<ISolverJobDocument | null> {
  return TenantContext.run(institutionId, async () => {
    const job = await SolverJob.findOne({ jobId });
    if (!job) return null;

    if (['SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(job.status)) {
      return job;
    }

    const pending = pendingPayloads.get(jobId);
    if (pending) {
      pending.cancelRequested = true;
    }

    if (job.solverWorkerJobId) {
      await cancelRemoteSolverWorkerJob(solverUrl, job.solverWorkerJobId).catch(() => undefined);
    }

    const updated = await SolverJob.findOneAndUpdate(
      { jobId, status: { $in: ['QUEUED', 'RUNNING'] } },
      {
        $set: {
          status: 'CANCELLED',
          phase: 'CANCELLED',
          completedAt: new Date(),
          error: {
            type: 'https://asquare.internal/errors/job-cancelled',
            title: 'Solver Job Cancelled',
            status: 499,
            detail: 'Solver job was cancelled by an authorized user.',
          },
        },
      },
      { returnDocument: 'after' }
    );

    const finalJob = updated || (await SolverJob.findOne({ jobId }));
    if (finalJob) {
      pendingPayloads.delete(jobId);
      emitJobUpdate(finalJob);
    }
    return finalJob;
  });
}

async function cancelRemoteSolverWorkerJob(solverUrl: string, workerJobId: string): Promise<void> {
  const url = `${solverUrl.replace(/\/+$/, '')}/jobs/${encodeURIComponent(workerJobId)}/cancel`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    await fetch(url, { method: 'POST', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function pumpSolverQueue(): Promise<void> {
  if (isShuttingDown) return;

  try {
    const runningGlobal = await SolverJob.countDocuments(
      { status: 'RUNNING' },
      { skipTenantScoping: true }
    );
    if (runningGlobal >= MAX_GLOBAL_ACTIVE_SOLVES) {
      return;
    }

    const queuedJobs = await SolverJob.find(
      { status: 'QUEUED' },
      null,
      { skipTenantScoping: true }
    )
      .sort({ createdAt: 1 })
      .limit(20)
      .lean();

    let availableSlots = MAX_GLOBAL_ACTIVE_SOLVES - runningGlobal;

    for (const qj of queuedJobs) {
      if (availableSlots <= 0 || isShuttingDown) break;
      const pending = pendingPayloads.get(qj.jobId);
      if (!pending) {
        // Orphaned QUEUED row whose in-memory payload disappeared (e.g. different worker)
        continue;
      }

      const runningForTenant = await SolverJob.countDocuments(
        { institutionId: qj.institutionId, status: 'RUNNING' },
        { skipTenantScoping: true }
      );
      if (runningForTenant >= MAX_TENANT_ACTIVE_SOLVES) {
        continue;
      }

      // Atomically claim job from QUEUED -> RUNNING
      const claimed = await SolverJob.findOneAndUpdate(
        { jobId: qj.jobId, status: 'QUEUED' },
        {
          $set: {
            status: 'RUNNING',
            phase: 'DISPATCHING_SOLVER',
            progress: 15,
            startedAt: new Date(),
          },
        },
        { returnDocument: 'after', skipTenantScoping: true }
      );

      if (!claimed) continue;

      availableSlots -= 1;
      emitJobUpdate(claimed);
      void executeClaimedJob(claimed, pending)
        .catch((err: any) => {
          logger.warn('Background solver job execution trapped error', {
            data: { jobId: qj.jobId, error: err?.message },
          });
        })
        .finally(() => {
          pendingPayloads.delete(qj.jobId);
          schedulePump();
        });
    }
  } catch (err: any) {
    logger.warn('Solver job pump cycle encountered error', { data: { error: err?.message } });
  }
}

async function executeClaimedJob(
  claimed: ISolverJobDocument,
  pending: PendingJobPayload
): Promise<void> {
  const { params, payload } = pending;
  const institutionId = String(claimed.institutionId);
  const jobId = claimed.jobId;
  const solverUrl = (params.solverUrl || DEFAULT_SOLVER_URL).replace(/\/+$/, '');
  const timeLimitSeconds = payload.solveOptions?.timeLimitSeconds ?? 30;
  const hardDeadlineMs = (timeLimitSeconds + 20) * 1000;

  await TenantContext.run(institutionId, async () => {
    try {
      if (pending.cancelRequested || isShuttingDown) {
        await markJobCancelled(jobId);
        return;
      }

      const solverPayload = { ...payload, jobId };
      let solveResult: SolveResult;

      // Prefer remote async /jobs endpoint; fall back cleanly to synchronous /solve
      const asyncSubmission = await trySubmitRemoteAsyncJob(solverUrl, solverPayload);

      if (asyncSubmission.supported && asyncSubmission.workerJobId) {
        if (pending.cancelRequested || isShuttingDown) {
          await cancelRemoteSolverWorkerJob(solverUrl, asyncSubmission.workerJobId).catch(() => undefined);
          await markJobCancelled(jobId);
          return;
        }
        await SolverJob.updateOne(
          { jobId },
          {
            $set: {
              solverWorkerJobId: asyncSubmission.workerJobId,
              phase: 'OPTIMIZING_SCHEDULE',
              progress: 25,
            },
          }
        ).catch(() => undefined);
        emitJobUpdate({
          jobId,
          status: 'RUNNING',
          progress: 25,
          phase: 'OPTIMIZING_SCHEDULE',
        });

        solveResult = await pollRemoteSolverJob(
          solverUrl,
          asyncSubmission.workerJobId,
          jobId,
          pending,
          hardDeadlineMs
        );
      } else {
        await SolverJob.updateOne(
          { jobId },
          { $set: { phase: 'OPTIMIZING_SCHEDULE', progress: 35 } }
        );
        emitJobUpdate({
          jobId,
          status: 'RUNNING',
          progress: 35,
          phase: 'OPTIMIZING_SCHEDULE',
        });
        solveResult = await dispatchSolveRequest(payload, solverUrl);
      }

      if (pending.cancelRequested || solveResult.status === 'CANCELLED') {
        await markJobCancelled(jobId);
        return;
      }

      await SolverJob.updateOne(
        { jobId },
        { $set: { phase: 'PERSISTING_TIMETABLE', progress: 85 } }
      ).catch(() => undefined);
      emitJobUpdate({
        jobId,
        status: 'RUNNING',
        progress: 85,
        phase: 'PERSISTING_TIMETABLE',
      });

      const persisted = await persistSolveResult(payload, solveResult, {
        triggeredBy: params.userId,
        jobId,
        cacheHit: false,
        parentTimetableId: params.parentTimetableId,
      });

      if (params.userId && Types.ObjectId.isValid(params.userId)) {
        await recordAuditLog({
          institutionId,
          userId: params.userId,
          action: 'SOLVE_TRIGGERED',
          resourceType: 'Timetable',
          resourceId: String(persisted.timetable._id),
          diff: {
            jobId,
            academicYear: persisted.timetable.academicYear,
            term: persisted.timetable.term,
            status: solveResult.status,
            solveTimeMs: solveResult.solveTimeMs,
            sessionCount: persisted.timetable.sessions?.length || 0,
          },
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });
      }

      const finished = await SolverJob.findOneAndUpdate(
        { jobId, status: { $ne: 'CANCELLED' } },
        {
          $set: {
            status: 'SUCCEEDED',
            phase: 'COMPLETED',
            progress: 100,
            timetableId: persisted.timetable._id,
            generationRunId: new Types.ObjectId(persisted.generationRunId),
            completedAt: new Date(),
          },
        },
        { returnDocument: 'after' }
      );

      if (finished) {
        emitJobUpdate(finished);
      }
    } catch (err: any) {
      if (pending.cancelRequested) {
        await markJobCancelled(jobId);
        return;
      }

      const isTimeout = err instanceof SolverTimeoutError;
      const isInfeasible = err instanceof SolverInfeasibleError;
      const isConn = err instanceof SolverConnectionError;

      const finalStatus: SolverJobStatus = isTimeout ? 'TIMED_OUT' : 'FAILED';
      const structuredError: ISolverJobDocument['error'] = isInfeasible
        ? {
            type: 'https://asquare.internal/errors/solver-infeasible',
            title: 'Timetable Solver Infeasible',
            status: 422,
            detail: err.message,
            musExplanation: err.message,
            conflictingRuleIds: err.conflictingRuleIds || [],
          }
        : isTimeout
        ? {
            type: 'https://asquare.internal/errors/solver-timeout',
            title: 'Solver Execution Timeout',
            status: 504,
            detail: err.message,
          }
        : isConn
        ? {
            type: 'https://asquare.internal/errors/solver-unavailable',
            title: 'Solver Service Unavailable',
            status: 502,
            detail: err.message,
          }
        : {
            type: 'https://asquare.internal/errors/solver-failed',
            title: 'Solver Job Failed',
            status: 500,
            detail: err?.message || 'Unexpected solver failure',
          };

      try {
        const failed = await SolverJob.findOneAndUpdate(
          { jobId, status: { $ne: 'CANCELLED' } },
          {
            $set: {
              status: finalStatus,
              phase: finalStatus,
              progress: 100,
              error: structuredError,
              completedAt: new Date(),
            },
          },
          { returnDocument: 'after' }
        );

        if (failed) {
          emitJobUpdate(failed);
        }
      } catch (dbErr: any) {
        logger.warn('Failed to persist FAILED solver job status (DB unavailable)', {
          data: { jobId, originalError: err?.message, dbError: dbErr?.message },
        });
      }
    }
  });
}

async function markJobCancelled(jobId: string): Promise<void> {
  try {
    const cancelled = await SolverJob.findOneAndUpdate(
      { jobId, status: { $in: ['QUEUED', 'RUNNING'] } },
      {
        $set: {
          status: 'CANCELLED',
          phase: 'CANCELLED',
          completedAt: new Date(),
          error: {
            type: 'https://asquare.internal/errors/job-cancelled',
            title: 'Solver Job Cancelled',
            status: 499,
            detail: 'Solver job cancelled.',
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (cancelled) emitJobUpdate(cancelled);
  } catch (dbErr: any) {
    logger.warn('Failed to persist CANCELLED solver job status (DB unavailable)', {
      data: { jobId, error: dbErr?.message },
    });
  }
}

async function trySubmitRemoteAsyncJob(
  solverUrl: string,
  payload: any
): Promise<{ supported: boolean; workerJobId?: string }> {
  const url = `${solverUrl}/jobs`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (response.status === 404 || response.status === 405 || response.status === 501) {
      return { supported: false };
    }
    if (!response.ok) {
      if (response.status === 503) {
        throw new SolverConnectionError(`Solver unavailable (HTTP ${response.status})`);
      }
      return { supported: false };
    }
    const body = (await response.json()) as { jobId?: string };
    if (!body?.jobId) {
      return { supported: false };
    }
    return { supported: true, workerJobId: body.jobId };
  } catch (err: any) {
    if (err instanceof SolverConnectionError) throw err;
    // Any connection/abort error falls through cleanly to dispatchSolveRequest retry handler
    return { supported: false };
  } finally {
    clearTimeout(timer);
  }
}

async function pollRemoteSolverJob(
  solverUrl: string,
  workerJobId: string,
  jobId: string,
  pending: PendingJobPayload,
  hardDeadlineMs: number
): Promise<SolveResult> {
  const startMs = Date.now();
  let lastProgress = 25;

  while (true) {
    if (pending.cancelRequested || isShuttingDown) {
      await cancelRemoteSolverWorkerJob(solverUrl, workerJobId).catch(() => undefined);
      return {
        status: 'CANCELLED',
        solveTimeMs: Date.now() - startMs,
        objectiveValue: 0,
        gapPercent: 0,
        sessions: [],
        musExplanation: 'Solver job cancelled.',
      };
    }

    if (Date.now() - startMs > hardDeadlineMs) {
      await cancelRemoteSolverWorkerJob(solverUrl, workerJobId).catch(() => undefined);
      throw new SolverTimeoutError(`Solver job exceeded wall-clock budget (${hardDeadlineMs}ms)`);
    }

    const pollController = new AbortController();
    const pollTimer = setTimeout(() => pollController.abort(), 5000);
    let pollResp: Response;
    try {
      pollResp = await fetch(`${solverUrl}/jobs/${encodeURIComponent(workerJobId)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: pollController.signal,
      });
    } finally {
      clearTimeout(pollTimer);
    }

    if (!pollResp.ok) {
      throw new SolverConnectionError(`Solver job polling failed (HTTP ${pollResp.status})`);
    }

    const statusDoc = (await pollResp.json()) as {
      status: string;
      progress?: number;
      result?: SolveResult;
      error?: string;
    };

    if (statusDoc.status === 'SUCCEEDED' && statusDoc.result) {
      return statusDoc.result;
    }
    if (statusDoc.status === 'TIMED_OUT') {
      if (statusDoc.result && statusDoc.result.status === 'TIMEOUT') {
        return statusDoc.result;
      }
      throw new SolverTimeoutError(statusDoc.error || 'Solver worker job timed out.');
    }
    if (statusDoc.status === 'CANCELLED') {
      return {
        status: 'CANCELLED',
        solveTimeMs: Date.now() - startMs,
        objectiveValue: 0,
        gapPercent: 0,
        sessions: [],
        musExplanation: 'Cancelled in solver worker.',
      };
    }
    if (statusDoc.status === 'FAILED') {
      throw new SolverConnectionError(statusDoc.error || 'Remote solver job failed');
    }

    const nextProgress = Math.min(80, Math.max(lastProgress + 5, Number(statusDoc.progress || lastProgress)));
    if (nextProgress !== lastProgress) {
      lastProgress = nextProgress;
      await SolverJob.updateOne({ jobId }, { $set: { progress: nextProgress } }).catch(() => undefined);
      emitJobUpdate({
        jobId,
        status: 'RUNNING',
        progress: nextProgress,
        phase: 'OPTIMIZING_SCHEDULE',
      });
    }

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

export async function recoverInterruptedSolverJobs(): Promise<number> {
  const res = await SolverJob.updateMany(
    { status: { $in: ['QUEUED', 'RUNNING'] } },
    {
      $set: {
        status: 'FAILED',
        phase: 'INTERRUPTED',
        completedAt: new Date(),
        error: {
          type: 'https://asquare.internal/errors/worker-restarted',
          title: 'Solver Job Interrupted',
          status: 500,
          detail: 'Solver worker process restarted before this job completed. Re-trigger generation safely.',
        },
      },
    },
    { skipTenantScoping: true } as any
  );
  return res.modifiedCount || 0;
}

export async function shutdownSolverJobs(): Promise<void> {
  isShuttingDown = true;
  for (const timer of activeTimers) {
    clearTimeout(timer);
  }
  activeTimers.clear();
  for (const [, pending] of pendingPayloads) {
    pending.cancelRequested = true;
  }
  pendingPayloads.clear();
  jobEvents.removeAllListeners();
}
