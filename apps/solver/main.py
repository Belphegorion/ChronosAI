"""
ChronosAI — Parameterized CP-SAT Timetable Solver Microservice
FastAPI microservice executing Google OR-Tools CP-SAT discrete optimization.
"""

from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

try:
    from ortools.sat.python import cp_model
    ORTOOLS_AVAILABLE = True
except ImportError:
    ORTOOLS_AVAILABLE = False

from models import SolveRequestPayload, SolveResult
from solver_engine import SolverEngine

app = FastAPI(
    title="ChronosAI Solver Service",
    description="Autonomous Neuro-Symbolic Timetable Optimization Engine",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "chronosai-solver",
        "version": "2.0.0",
        "ortools_available": ORTOOLS_AVAILABLE,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/")
def root():
    return {
        "name": "ChronosAI Solver Microservice",
        "version": "2.0.0",
        "health": "/health",
        "solve": "/solve",
    }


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

    try:
        engine = SolverEngine(payload)
        result = engine.solve()
        return result
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Solver execution failed: {str(e)}",
        )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
