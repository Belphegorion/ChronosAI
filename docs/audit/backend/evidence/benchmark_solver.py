import sys
import os
import time
import json
import psutil

sys.path.insert(0, os.path.abspath('apps/solver'))

from models import (
    SolveRequestPayload,
    TimeConfig,
    TimeBreak,
    Cohort,
    StudentGroup,
    Educator,
    UnavailableSlot,
    Venue,
    CourseOffering,
    ElectiveBasket,
    HODRule,
    SolveOptions,
)
from solver_engine import SolverEngine

def create_benchmark_instance(target_sessions: int, name: str) -> SolveRequestPayload:
    # Scale parameters proportionally
    days = [1, 2, 3, 4, 5]
    slots_per_day = 8
    time_config = TimeConfig(
        days=days,
        dayStart="09:00",
        slotMinutes=60,
        slotsPerDay=slots_per_day,
        breaks=[TimeBreak(afterSlot=4, minutes=60, label="Lunch Recess")]
    )
    
    # Each cohort needs ~20-25 sessions
    cohort_sessions_target = 22
    num_cohorts = max(2, target_sessions // cohort_sessions_target)
    
    cohorts = []
    student_groups = []
    for c_i in range(num_cohorts):
        c_id = f"COH_{c_i}"
        cohorts.append(Cohort(id=c_id, code=f"C{c_i}", headcount=60))
        student_groups.append(StudentGroup(id=f"SG_{c_i}_A", cohortId=c_id, code=f"B{c_i}A", headcount=30))
        student_groups.append(StudentGroup(id=f"SG_{c_i}_B", cohortId=c_id, code=f"B{c_i}B", headcount=30))
        
    # Venues: ensure plenty of capacity
    num_venues = max(4, num_cohorts * 2)
    venues = []
    for v_i in range(num_venues):
        vt = "VT_LEC" if v_i % 2 == 0 else "VT_LAB"
        venues.append(Venue(id=f"VEN_{v_i}", code=f"R{100+v_i}", venueTypeId=vt, capacity=80))
        
    # Educators: ensure plenty of capacity
    num_educators = max(4, num_cohorts * 3)
    educators = []
    for e_i in range(num_educators):
        educators.append(Educator(
            id=f"EDU_{e_i}",
            name=f"Prof {e_i}",
            employeeCode=f"EMP{e_i}",
            maxHoursPerDay=6,
            maxHoursPerWeek=30,
        ))
        
    offerings = []
    created_sessions = 0
    off_id = 0
    while created_sessions < target_sessions:
        c = cohorts[off_id % len(cohorts)]
        e = educators[off_id % len(educators)]
        is_lab = (off_id % 3 == 0)
        vt = "VT_LAB" if is_lab else "VT_LEC"
        dur = 2 if is_lab else 1
        sessions = 2
        
        sg_id = None
        if is_lab:
            c_groups = [g for g in student_groups if g.cohortId == c.id]
            sg_id = c_groups[off_id % len(c_groups)].id
            
        offerings.append(CourseOffering(
            id=f"OFF_{off_id}",
            courseId=f"CRS_{off_id}",
            courseCode=f"CS{100+off_id}",
            cohortId=c.id,
            educatorId=e.id,
            requiredVenueTypeId=vt,
            sessionsPerWeek=sessions,
            sessionDurationSlots=dur,
            studentGroupId=sg_id,
        ))
        created_sessions += sessions
        off_id += 1

    return SolveRequestPayload(
        institutionId="BENCHMARK",
        academicYear="2026-2027",
        term="ODD",
        timeConfig=time_config,
        cohorts=cohorts,
        studentGroups=student_groups,
        educators=educators,
        venues=venues,
        offerings=offerings,
        solveOptions=SolveOptions(
            timeLimitSeconds=30,
            searchWorkers=4,
            randomSeed=42,
        )
    )

def main():
    benchmarks = [
        {"name": "Small (50 sessions)", "target": 50},
        {"name": "Medium (200 sessions)", "target": 200},
        {"name": "Large (450 sessions)", "target": 450},
        {"name": "Saturated (800+ sessions)", "target": 800},
    ]

    process = psutil.Process(os.getpid())
    results = []

    print("=== Running Solver Benchmark Suite ===")
    for b in benchmarks:
        print(f"\nBenchmarking {b['name']}...")
        payload = create_benchmark_instance(b["target"], b["name"])
        total_sessions = sum(o.sessionsPerWeek for o in payload.offerings)
        
        mem_before_mb = process.memory_info().rss / (1024 * 1024)
        t0 = time.perf_counter()
        
        engine = SolverEngine(payload)
        res = engine.solve()
        
        t_elapsed = time.perf_counter() - t0
        mem_after_mb = process.memory_info().rss / (1024 * 1024)
        
        bench_data = {
            "name": b["name"],
            "target_sessions": b["target"],
            "actual_sessions": total_sessions,
            "cohorts_count": len(payload.cohorts),
            "educators_count": len(payload.educators),
            "venues_count": len(payload.venues),
            "offerings_count": len(payload.offerings),
            "status": res.status,
            "solve_time_sec": round(t_elapsed, 3),
            "solve_time_ms": res.solveTimeMs,
            "objective_value": res.objectiveValue,
            "gap_percent": res.gapPercent,
            "rss_before_mb": round(mem_before_mb, 1),
            "rss_after_mb": round(mem_after_mb, 1),
            "scheduled_sessions_count": len(res.sessions),
        }
        results.append(bench_data)
        print(f"  Result: status={res.status}, time={round(t_elapsed, 3)}s, scheduled={len(res.sessions)}, peak RSS={round(mem_after_mb, 1)}MB")

    with open("docs/audit/backend/evidence/solver_benchmarks.json", "w") as f:
        json.dump(results, f, indent=2)
    print("\nBenchmark results written to docs/audit/backend/evidence/solver_benchmarks.json")

if __name__ == "__main__":
    main()
