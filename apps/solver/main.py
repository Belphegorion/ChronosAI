"""
Asquare (A²) - Parameterized Google OR-Tools CP-SAT Solver Service
Exposes synchronous (/solve), asynchronous job-queued (/jobs), readiness (/health/ready),
liveness (/health), and Prometheus metrics (/metrics) endpoints.
"""

from __future__ import annotations

from collections import OrderedDict
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import json
import logging
import os
import threading
import time
from typing import Any, Dict, Optional
import uuid

from fastapi import FastAPI, HTTPException, Response, status

try:
    from ortools import __version__ as ORTOOLS_VERSION  # type: ignore
except Exception:
    ORTOOLS_VERSION = None

from models import SolveJobStatusResponse, SolveRequestPayload, SolveResult
from solver_engine import ORTOOLS_AVAILABLE, SolverEngine, _get_rss_mb


# ---------------------------------------------------------------------------
# Structured JSON logging & bounded configuration
# ---------------------------------------------------------------------------
def _env_int(name: str, default: int, min_val: int, max_val: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        val = int(raw)
    except ValueError as exc:
        raise RuntimeError(f"Invalid integer configuration for {name}: {raw!r}") from exc
    if val < min_val or val > max_val:
        raise RuntimeError(f"Configuration {name}={val} out of allowed bounds [{min_val}, {max_val}]")
    return val


MAX_CONCURRENT_JOBS = _env_int("SOLVER_MAX_CONCURRENT_JOBS", min(4, os.cpu_count() or 2), 1, 32)
MAX_WORKERS_PER_JOB = _env_int("SOLVER_MAX_WORKERS_PER_JOB", 4, 1, 32)
MAX_TIME_LIMIT_SECONDS = _env_int("SOLVER_MAX_TIME_LIMIT_SECONDS", 300, 1, 3600)
MAX_JOB_HISTORY = _env_int("SOLVER_MAX_JOB_HISTORY", 200, 10, 5000)


class _JsonLogFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload: Dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "service": "asquare-solver",
            "logger": record.name,
            "message": record.getMessage(),
        }
        for key in ("jobId", "status", "solveTimeMs", "numVariables", "numConstraints", "institutionId"):
            if hasattr(record, key):
                payload[key] = getattr(record, key)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def _setup_logger() -> logging.Logger:
    log = logging.getLogger("asquare.solver")
    if not log.handlers:
        handler = logging.StreamHandler()
        if os.getenv("LOG_FORMAT", "json").lower() != "text":
            handler.setFormatter(_JsonLogFormatter())
        else:
            handler.setFormatter(logging.Formatter("[%(levelname)s] %(name)s: %(message)s"))
        log.addHandler(handler)
    log.setLevel(getattr(logging, os.getenv("LOG_LEVEL", "INFO").upper(), logging.INFO))
    log.propagate = False
    return log


logger = _setup_logger()


# ---------------------------------------------------------------------------
# In-memory job state + metrics (thread-safe across CP-SAT worker threads)
# ---------------------------------------------------------------------------
@dataclass
class _SolverJobRecord:
    job_id: str
    status: str  # QUEUED | RUNNING | SUCCEEDED | FAILED | CANCELLED | TIMED_OUT
    progress: int = 0
    phase: str = "queued"
    created_at: float = field(default_factory=time.time)
    started_at: Optional[float] = None
    completed_at: Optional[float] = None
    result: Optional[SolveResult] = None
    error: Optional[str] = None
    cancel_event: threading.Event = field(default_factory=threading.Event)
    future: Optional[Future[Any]] = None

    def to_response(self) -> SolveJobStatusResponse:
        return SolveJobStatusResponse(
            jobId=self.job_id,
            status=self.status,
            progress=self.progress,
            phase=self.phase,
            createdAt=self.created_at,
            startedAt=self.started_at,
            completedAt=self.completed_at,
            result=self.result,
            error=self.error,
        )


_jobs_lock = threading.Lock()
_jobs: "OrderedDict[str, _SolverJobRecord]" = OrderedDict()

_metrics_lock = threading.Lock()
_metrics_counts: Dict[str, int] = {
    "requests_total": 0,
    "jobs_submitted_total": 0,
    "status_OPTIMAL": 0,
    "status_FEASIBLE": 0,
    "status_INFEASIBLE": 0,
    "status_TIMEOUT": 0,
    "status_UNKNOWN": 0,
    "status_MODEL_INVALID": 0,
    "status_CANCELLED": 0,
    "errors_total": 0,
}
_metrics_duration_sum_ms: float = 0.0
_metrics_duration_count: int = 0

_executor: Optional[ThreadPoolExecutor] = None


def _get_executor() -> ThreadPoolExecutor:
    global _executor
    if _executor is None:
        _executor = ThreadPoolExecutor(
            max_workers=MAX_CONCURRENT_JOBS,
            thread_name_prefix="asquare-cpsat",
        )
    return _executor


def _enforce_payload_bounds(payload: SolveRequestPayload) -> None:
    if payload.solveOptions is None:
        return
    if payload.solveOptions.timeLimitSeconds > MAX_TIME_LIMIT_SECONDS:
        payload.solveOptions.timeLimitSeconds = MAX_TIME_LIMIT_SECONDS
    if payload.solveOptions.searchWorkers and payload.solveOptions.searchWorkers > MAX_WORKERS_PER_JOB:
        payload.solveOptions.searchWorkers = MAX_WORKERS_PER_JOB


def _record_solve_metrics(result: SolveResult) -> None:
    global _metrics_duration_sum_ms, _metrics_duration_count
    with _metrics_lock:
        _metrics_counts["requests_total"] += 1
        key = f"status_{result.status}"
        _metrics_counts[key] = _metrics_counts.get(key, 0) + 1
        _metrics_duration_sum_ms += float(result.solveTimeMs)
        _metrics_duration_count += 1


def _prune_job_history() -> None:
    while len(_jobs) > MAX_JOB_HISTORY:
        oldest_id, oldest_rec = next(iter(_jobs.items()))
        if oldest_rec.status in ("QUEUED", "RUNNING"):
            # Move active job to end so completed jobs are evicted first
            _jobs.move_to_end(oldest_id)
            if all(r.status in ("QUEUED", "RUNNING") for r in _jobs.values()):
                break
        else:
            _jobs.popitem(last=False)


def _execute_job(job_id: str, payload: SolveRequestPayload) -> None:
    with _jobs_lock:
        rec = _jobs.get(job_id)
        if rec is None:
            return
        if rec.cancel_event.is_set() or rec.status == "CANCELLED":
            rec.status = "CANCELLED"
            rec.phase = "cancelled"
            rec.completed_at = time.time()
            return
        rec.status = "RUNNING"
        rec.phase = "solving"
        rec.progress = 20
        rec.started_at = time.time()

    try:
        engine = SolverEngine(payload, cancel_event=rec.cancel_event)
        result = engine.solve()
        _record_solve_metrics(result)

        with _jobs_lock:
            rec.result = result
            rec.completed_at = time.time()
            if rec.cancel_event.is_set() or result.status == "CANCELLED":
                rec.status = "CANCELLED"
                rec.phase = "cancelled"
            elif result.status == "TIMEOUT":
                rec.status = "TIMED_OUT"
                rec.phase = "timed_out"
                rec.progress = 100
            elif result.status == "MODEL_INVALID":
                rec.status = "FAILED"
                rec.phase = "failed"
                rec.error = result.musExplanation
                rec.progress = 100
            else:
                rec.status = "SUCCEEDED"
                rec.phase = "completed"
                rec.progress = 100

        logger.info(
            "Async solver job finished",
            extra={
                "jobId": job_id,
                "status": result.status,
                "solveTimeMs": result.solveTimeMs,
                "numVariables": result.metrics.numVariables if result.metrics else None,
                "numConstraints": result.metrics.numConstraints if result.metrics else None,
                "institutionId": payload.institutionId,
            },
        )
    except Exception as exc:
        with _metrics_lock:
            _metrics_counts["errors_total"] += 1
        with _jobs_lock:
            rec.status = "FAILED"
            rec.phase = "failed"
            rec.error = str(exc)
            rec.completed_at = time.time()
        logger.exception("Async solver job raised exception", extra={"jobId": job_id})


@asynccontextmanager
async def _lifespan(app: FastAPI):
    _get_executor()
    logger.info(
        "Solver microservice started (maxConcurrentJobs=%s, maxWorkersPerJob=%s, ortools=%s)",
        MAX_CONCURRENT_JOBS,
        MAX_WORKERS_PER_JOB,
        ORTOOLS_VERSION,
    )
    yield
    with _jobs_lock:
        for rec in _jobs.values():
            if rec.status in ("QUEUED", "RUNNING"):
                rec.cancel_event.set()
    if _executor is not None:
        _executor.shutdown(wait=True, cancel_futures=True)


app = FastAPI(
    title="Asquare (A²) Solver Microservice",
    description="Parameterized Discrete Academic Timetabling Engine powered by Google OR-Tools CP-SAT",
    version="2.1.0",
    lifespan=_lifespan,
)


@app.get("/")
def root():
    return {
        "name": "Asquare (A²) Solver Microservice",
        "version": "2.1.0",
        "ortoolsAvailable": ORTOOLS_AVAILABLE,
        "ortoolsVersion": ORTOOLS_VERSION,
        "endpoints": {
            "health": "/health",
            "ready": "/health/ready",
            "metrics": "/metrics",
            "solve": "/solve",
            "jobs": "/jobs",
        },
    }


@app.get("/health")
def health_check():
    with _jobs_lock:
        active_count = sum(1 for r in _jobs.values() if r.status in ("QUEUED", "RUNNING"))
    return {
        "status": "healthy" if ORTOOLS_AVAILABLE else "degraded",
        "service": "asquare-solver",
        "ortools_available": ORTOOLS_AVAILABLE,
        "ortoolsVersion": ORTOOLS_VERSION,
        "activeJobs": active_count,
        "maxConcurrentJobs": MAX_CONCURRENT_JOBS,
        "peakMemoryMb": _get_rss_mb(),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/health/ready")
def readiness_check():
    if not ORTOOLS_AVAILABLE:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="OR-Tools backend unavailable.",
        )
    return {
        "status": "ready",
        "ortoolsAvailable": True,
        "maxConcurrentJobs": MAX_CONCURRENT_JOBS,
    }


@app.get("/metrics")
def prometheus_metrics():
    with _jobs_lock:
        active_count = sum(1 for r in _jobs.values() if r.status in ("QUEUED", "RUNNING"))
        queued_count = sum(1 for r in _jobs.values() if r.status == "QUEUED")
        running_count = sum(1 for r in _jobs.values() if r.status == "RUNNING")

    with _metrics_lock:
        counts = dict(_metrics_counts)
        dur_sum = _metrics_duration_sum_ms
        dur_cnt = _metrics_duration_count

    lines = [
        "# HELP asquare_solver_requests_total Total synchronous and asynchronous solver executions.",
        "# TYPE asquare_solver_requests_total counter",
        f"asquare_solver_requests_total {counts.get('requests_total', 0)}",
        "# HELP asquare_solver_jobs_submitted_total Total async solver jobs submitted.",
        "# TYPE asquare_solver_jobs_submitted_total counter",
        f"asquare_solver_jobs_submitted_total {counts.get('jobs_submitted_total', 0)}",
        "# HELP asquare_solver_errors_total Total unhandled solver execution exceptions.",
        "# TYPE asquare_solver_errors_total counter",
        f"asquare_solver_errors_total {counts.get('errors_total', 0)}",
        "# HELP asquare_solver_active_jobs Currently active (queued or running) jobs.",
        "# TYPE asquare_solver_active_jobs gauge",
        f"asquare_solver_active_jobs {active_count}",
        "# HELP asquare_solver_queued_jobs Currently queued solver jobs.",
        "# TYPE asquare_solver_queued_jobs gauge",
        f"asquare_solver_queued_jobs {queued_count}",
        "# HELP asquare_solver_running_jobs Currently running solver jobs.",
        "# TYPE asquare_solver_running_jobs gauge",
        f"asquare_solver_running_jobs {running_count}",
        "# HELP asquare_solver_solve_duration_ms_sum Sum of solve durations in milliseconds.",
        "# TYPE asquare_solver_solve_duration_ms_sum counter",
        f"asquare_solver_solve_duration_ms_sum {dur_sum:.2f}",
        "# HELP asquare_solver_solve_duration_ms_count Number of recorded solve durations.",
        "# TYPE asquare_solver_solve_duration_ms_count counter",
        f"asquare_solver_solve_duration_ms_count {dur_cnt}",
        "# HELP asquare_solver_status_total Solver outcomes partitioned by status.",
        "# TYPE asquare_solver_status_total counter",
    ]
    for st in ("OPTIMAL", "FEASIBLE", "INFEASIBLE", "TIMEOUT", "UNKNOWN", "MODEL_INVALID", "CANCELLED"):
        lines.append(f'asquare_solver_status_total{{status="{st}"}} {counts.get(f"status_{st}", 0)}')

    rss = _get_rss_mb()
    if rss is not None:
        lines.extend([
            "# HELP asquare_solver_process_rss_mb Solver process resident memory in megabytes.",
            "# TYPE asquare_solver_process_rss_mb gauge",
            f"asquare_solver_process_rss_mb {rss}",
        ])

    return Response(content="\n".join(lines) + "\n", media_type="text/plain; version=0.0.4")


@app.post("/solve", response_model=SolveResult)
def solve_timetable(payload: SolveRequestPayload):
    """
    Executes discrete optimization over dynamic timetable grid and constraints.
    Returns optimal/feasible schedule sessions or minimal unsatisfiable subset (MUS) on infeasibility.
    """
    if not ORTOOLS_AVAILABLE:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OR-Tools solver backend is unavailable in this environment.",
        )

    _enforce_payload_bounds(payload)
    try:
        engine = SolverEngine(payload)
        result = engine.solve()
        _record_solve_metrics(result)
        logger.info(
            "Synchronous solve completed",
            extra={
                "jobId": payload.jobId,
                "status": result.status,
                "solveTimeMs": result.solveTimeMs,
                "numVariables": result.metrics.numVariables if result.metrics else None,
                "numConstraints": result.metrics.numConstraints if result.metrics else None,
                "institutionId": payload.institutionId,
            },
        )
        return result
    except Exception as exc:
        with _metrics_lock:
            _metrics_counts["errors_total"] += 1
        logger.exception("Solver execution failed", extra={"jobId": payload.jobId})
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Solver execution failed: {str(exc)}",
        )


@app.post("/jobs", response_model=SolveJobStatusResponse, status_code=status.HTTP_202_ACCEPTED)
def submit_solve_job(payload: SolveRequestPayload):
    """Submits a solve request to the bounded background ThreadPoolExecutor queue."""
    if not ORTOOLS_AVAILABLE:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OR-Tools solver backend is unavailable in this environment.",
        )

    _enforce_payload_bounds(payload)
    job_id = payload.jobId or str(uuid.uuid4())
    payload.jobId = job_id

    with _jobs_lock:
        existing = _jobs.get(job_id)
        if existing is not None:
            return existing.to_response()

        rec = _SolverJobRecord(job_id=job_id, status="QUEUED", progress=5, phase="queued")
        _jobs[job_id] = rec
        _prune_job_history()

        with _metrics_lock:
            _metrics_counts["jobs_submitted_total"] += 1

        rec.future = _get_executor().submit(_execute_job, job_id, payload)
        return rec.to_response()


@app.get("/jobs/{job_id}", response_model=SolveJobStatusResponse)
def get_solve_job(job_id: str):
    with _jobs_lock:
        rec = _jobs.get(job_id)
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")
        return rec.to_response()


@app.post("/jobs/{job_id}/cancel", response_model=SolveJobStatusResponse)
def cancel_solve_job(job_id: str):
    with _jobs_lock:
        rec = _jobs.get(job_id)
        if rec is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Job {job_id} not found")
        rec.cancel_event.set()
        if rec.future is not None and rec.future.cancel():
            rec.status = "CANCELLED"
            rec.phase = "cancelled"
            rec.completed_at = time.time()
        elif rec.status in ("QUEUED", "RUNNING"):
            rec.phase = "cancelling"
        return rec.to_response()
