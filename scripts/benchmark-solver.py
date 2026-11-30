import os
import sys
import time
import json
import psutil

sys.path.insert(0, os.path.abspath("apps/solver"))

from models import (
    SolveRequestPayload,
    TimeConfig,
    TimeBreak,
    Cohort,
    StudentGroup,
    Educator,
    UnavailableSlot,
    Venue,
    Course,
    CourseOffering,
    SoftWeights,
    SolveOptions,
)
from solver_engine import SolverEngine


def build_college_tier(
    num_cohorts: int,
    num_educators: int,
    num_lec_venues: int,
    num_lab_venues: int,
    time_limit: int = 30,
    search_workers: int = 4,
    random_seed: int = 42,
    use_soft: bool = True,
) -> SolveRequestPayload:
    days = [1, 2, 3, 4, 5]
    slots_per_day = 8
    time_config = TimeConfig(
        days=days,
        dayStart="09:00",
        slotMinutes=60,
        slotsPerDay=slots_per_day,
        breaks=[TimeBreak(afterSlot=4, minutes=60, label="Lunch Recess")],
    )

    cohorts = []
    student_groups = []
    for c_i in range(num_cohorts):
        c_id = f"COH_{c_i}"
        cohorts.append(Cohort(id=c_id, code=f"C{c_i}", headcount=60))
        student_groups.append(
            StudentGroup(id=f"SG_{c_i}_0", cohortId=c_id, code=f"G{c_i}A", headcount=30)
        )
        student_groups.append(
            StudentGroup(id=f"SG_{c_i}_1", cohortId=c_id, code=f"G{c_i}B", headcount=30)
        )

    venues = []
    for v_i in range(num_lec_venues):
        venues.append(
            Venue(id=f"VEN_LEC_{v_i}", code=f"LH-{100 + v_i}", venueTypeId="VT_LEC", capacity=80)
        )
    for v_i in range(num_lab_venues):
        venues.append(
            Venue(id=f"VEN_LAB_{v_i}", code=f"LAB-{100 + v_i}", venueTypeId="VT_LAB", capacity=40)
        )

    educators = []
    for e_i in range(num_educators):
        educators.append(
            Educator(
                id=f"EDU_{e_i}",
                name=f"Prof. E{e_i}",
                employeeCode=f"EMP{e_i:03d}",
                maxHoursPerDay=6,
                maxHoursPerWeek=24,
                preferredSlots=[UnavailableSlot(day=1, slot=0), UnavailableSlot(day=2, slot=1)],
            )
        )

    courses = [
        Course(id="CRS_TH_0", code="CS101", name="Theory 0", type="THEORY", requiredVenueTypeId="VT_LEC"),
        Course(id="CRS_TH_1", code="CS102", name="Theory 1", type="THEORY", requiredVenueTypeId="VT_LEC"),
        Course(id="CRS_TH_2", code="CS103", name="Theory 2", type="THEORY", requiredVenueTypeId="VT_LEC"),
        Course(id="CRS_TH_3", code="CS104", name="Theory 3", type="THEORY", requiredVenueTypeId="VT_LEC"),
        Course(id="CRS_TH_4", code="CS105", name="Theory 4", type="THEORY", requiredVenueTypeId="VT_LEC"),
        Course(id="CRS_TH_5", code="CS106", name="Theory 5", type="THEORY", requiredVenueTypeId="VT_LEC"),
        Course(id="CRS_LB_0", code="CS191", name="Lab 0", type="LAB", requiredVenueTypeId="VT_LAB"),
        Course(id="CRS_LB_1", code="CS192", name="Lab 1", type="LAB", requiredVenueTypeId="VT_LAB"),
    ]

    theory_sessions = [4, 3, 3, 3, 2, 2]  # 17 units, 17 hrs
    offerings = []
    edu_idx = 0
    for c_i in range(num_cohorts):
        c_id = f"COH_{c_i}"
        for t_i, spw in enumerate(theory_sessions):
            edu = educators[edu_idx % num_educators]
            edu_idx += 1
            offerings.append(
                CourseOffering(
                    id=f"OFF_{c_i}_T{t_i}",
                    courseId=f"CRS_TH_{t_i}",
                    courseCode=f"CS{101 + t_i}",
                    cohortId=c_id,
                    educatorId=edu.id,
                    sessionsPerWeek=spw,
                    sessionDurationSlots=1,
                    requiredVenueTypeId="VT_LEC",
                )
            )
        for l_i in range(2):
            edu = educators[edu_idx % num_educators]
            edu_idx += 1
            offerings.append(
                CourseOffering(
                    id=f"OFF_{c_i}_L{l_i}",
                    courseId=f"CRS_LB_{l_i}",
                    courseCode=f"CS{191 + l_i}",
                    cohortId=c_id,
                    studentGroupId=f"SG_{c_i}_{l_i}",
                    educatorId=edu.id,
                    sessionsPerWeek=1,
                    sessionDurationSlots=2,
                    requiredVenueTypeId="VT_LAB",
                )
            )

    soft_weights = (
        SoftWeights(minimizeEducatorGaps=80.0, balanceDailyLoad=60.0, honorPreferences=40.0)
        if use_soft
        else SoftWeights(minimizeEducatorGaps=0.0, balanceDailyLoad=0.0, honorPreferences=0.0)
    )

    return SolveRequestPayload(
        institutionId="BENCHMARK",
        academicYear="2026-2027",
        term="ODD",
        timeConfig=time_config,
        cohorts=cohorts,
        studentGroups=student_groups,
        educators=educators,
        venues=venues,
        courses=courses,
        offerings=offerings,
        softWeights=soft_weights,
        solveOptions=SolveOptions(
            timeLimitSeconds=time_limit,
            searchWorkers=search_workers,
            randomSeed=random_seed,
        ),
    )


def run_benchmarks(out_path: str):
    tiers = [
        {"name": "Small", "cohorts": 4, "educators": 10, "lec": 5, "lab": 4},
        {"name": "Realistic College", "cohorts": 10, "educators": 24, "lec": 10, "lab": 8},
        {"name": "Large Stress", "cohorts": 24, "educators": 54, "lec": 22, "lab": 18},
    ]

    process = psutil.Process(os.getpid())
    results = []

    for t in tiers:
        payload = build_college_tier(
            num_cohorts=t["cohorts"],
            num_educators=t["educators"],
            num_lec_venues=t["lec"],
            num_lab_venues=t["lab"],
            time_limit=30,
            search_workers=4,
            random_seed=42,
            use_soft=True,
        )
        expected_units = sum(o.sessionsPerWeek for o in payload.offerings)
        expected_hours = sum(o.sessionsPerWeek * o.sessionDurationSlots for o in payload.offerings)

        rss_before_mb = round(process.memory_info().rss / (1024 * 1024), 2)
        t0 = time.perf_counter()
        engine = SolverEngine(payload)
        res = engine.solve()
        wall_ms = round((time.perf_counter() - t0) * 1000, 2)
        rss_after_mb = round(process.memory_info().rss / (1024 * 1024), 2)

        metrics = res.metrics
        row = {
            "tier": t["name"],
            "cohorts": len(payload.cohorts),
            "educators": len(payload.educators),
            "venues": len(payload.venues),
            "offerings": len(payload.offerings),
            "expectedUnits": expected_units,
            "expectedHours": expected_hours,
            "status": res.status,
            "solveTimeMs": res.solveTimeMs,
            "wallTimeMs": wall_ms,
            "firstSolutionTimeMs": getattr(metrics, "firstSolutionTimeMs", None) if metrics else None,
            "buildTimeMs": getattr(metrics, "buildTimeMs", None) if metrics else None,
            "numVariables": getattr(metrics, "numVariables", None) if metrics else None,
            "numConstraints": getattr(metrics, "numConstraints", None) if metrics else None,
            "scheduledSessions": len(res.sessions),
            "objectiveValue": res.objectiveValue,
            "gapPercent": res.gapPercent,
            "rssBeforeMb": rss_before_mb,
            "rssAfterMb": rss_after_mb,
        }
        results.append(row)
        print(json.dumps(row), flush=True)

    # Incremental re-solve benchmark on Realistic College tier
    from models import HODRule, HintSession, SolveOptions
    realistic = build_college_tier(10, 24, 12, 6, time_limit=15, search_workers=4, random_seed=42, use_soft=True)
    base_res = SolverEngine(realistic).solve()
    if base_res.sessions:
        new_rules = [
            HODRule(id="inc-rule-1", ruleType="TEMPORAL_BLACKOUT", courseOfferingId=realistic.offerings[0].id, targetDay=1, isHard=True),
            HODRule(id="inc-rule-2", ruleType="TEMPORAL_BLACKOUT", courseOfferingId=realistic.offerings[1].id, targetDay=2, isHard=True),
        ]
        # Full re-solve with 15s budget
        full_payload = realistic.model_copy(deep=True)
        full_payload.hodRules = new_rules
        full_payload.solveOptions = SolveOptions(timeLimitSeconds=15, searchWorkers=4, randomSeed=42)
        full_res = SolverEngine(full_payload).solve()

        # Incremental re-solve: warm-start all sessions + fix unaffected offerings
        affected = {realistic.offerings[0].id, realistic.offerings[1].id}
        hints = [
            HintSession(courseOfferingId=s.courseOfferingId, venueId=s.venueId, dayOfWeek=s.dayOfWeek, startSlotIndex=s.startSlotIndex)
            for s in base_res.sessions
        ]
        fixed = [h for h in hints if h.courseOfferingId not in affected][:100]
        inc_payload = realistic.model_copy(deep=True)
        inc_payload.hodRules = new_rules
        inc_payload.warmStartSessions = hints
        inc_payload.fixedSessions = fixed
        inc_payload.solveOptions = SolveOptions(timeLimitSeconds=15, searchWorkers=4, randomSeed=42, incrementalMode=True, stabilityWeight=40.0)
        inc_res = SolverEngine(inc_payload).solve()

        inc_summary = {
            "tier": "Incremental vs Full Re-Solve (Realistic)",
            "fullStatus": full_res.status,
            "fullSolveMs": full_res.solveTimeMs,
            "fullFirstSolutionMs": full_res.metrics.firstSolutionTimeMs if full_res.metrics else None,
            "fullObj": full_res.objectiveValue,
            "incStatus": inc_res.status,
            "incSolveMs": inc_res.solveTimeMs,
            "incFirstSolutionMs": inc_res.metrics.firstSolutionTimeMs if inc_res.metrics else None,
            "incObj": inc_res.objectiveValue,
            "incRetainedSessions": inc_res.metrics.retainedFromWarmStart if inc_res.metrics else None,
            "totalBaseSessions": len(base_res.sessions),
        }
        results.append(inc_summary)
        print(json.dumps(inc_summary), flush=True)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2)


if __name__ == "__main__":
    out_file = sys.argv[1] if len(sys.argv) > 1 else "docs/audit/backend/evidence/solver_tiers_current.json"
    run_benchmarks(out_file)
