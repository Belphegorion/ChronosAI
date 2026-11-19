"""
ChronosAI — Parameterized CP-SAT Timetable Solver Microservice
FastAPI microservice executing Google OR-Tools CP-SAT discrete optimization.
"""

from fastapi import FastAPI
from datetime import datetime, timezone

app = FastAPI(
    title="ChronosAI Solver Service",
    description="Autonomous Neuro-Symbolic Timetable Optimization Engine",
    version="2.0.0",
)

try:
    from ortools.sat.python import cp_model
    ORTOOLS_AVAILABLE = True
except ImportError:
    ORTOOLS_AVAILABLE = False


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
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
