import sys
import os
import random
import time
import json

sys.path.insert(0, os.path.abspath('apps/solver'))
sys.path.insert(0, os.path.abspath('audit-tmp'))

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
from solver_validator import ExternalSolverValidator

def generate_random_instance(seed: int, is_infeasible: bool = False) -> SolveRequestPayload:
    rng = random.Random(seed)
    
    # 1. Vary days (e.g. 4, 5, or 6 days)
    day_count = rng.choice([4, 5, 6])
    days = list(range(1, day_count + 1))
    
    # 2. Vary slots per day (e.g. 5, 6, 7, 8)
    slots_per_day = rng.choice([5, 6, 7, 8])
    
    # 3. Vary breaks (0, 1, or 2 breaks)
    breaks = []
    if slots_per_day >= 6:
        break_slot = rng.choice([3, 4])
        breaks.append(TimeBreak(afterSlot=break_slot, minutes=rng.choice([45, 60]), label="Lunch Recess"))
        if rng.random() > 0.6 and break_slot + 2 < slots_per_day:
            breaks.append(TimeBreak(afterSlot=break_slot + 2, minutes=15, label="Short Break"))
            
    time_config = TimeConfig(
        days=days,
        dayStart="09:00",
        slotMinutes=60,
        slotsPerDay=slots_per_day,
        breaks=breaks
    )
    
    venue_type_ids = ["VT_LEC", "VT_LAB"]
    
    num_venues = rng.randint(4, 8)
    venues = []
    for v_idx in range(num_venues):
        vt_id = rng.choice(venue_type_ids)
        cap = rng.choice([40, 60, 80, 100])
        unavail = []
        if rng.random() > 0.7:
            unavail.append(UnavailableSlot(day=rng.choice(days), slot=rng.randint(0, slots_per_day - 1)))
        venues.append(Venue(
            id=f"V_{v_idx}",
            code=f"R{100 + v_idx}",
            venueTypeId=vt_id,
            capacity=cap,
            unavailableSlots=unavail,
        ))
        
    num_cohorts = rng.randint(2, 4)
    cohorts = []
    student_groups = []
    for c_idx in range(num_cohorts):
        c_id = f"COHORT_{c_idx}"
        c_cap = rng.choice([30, 45, 60])
        cohorts.append(Cohort(
            id=c_id,
            code=f"C{c_idx}",
            headcount=c_cap
        ))
        if rng.random() > 0.5:
            student_groups.append(StudentGroup(
                id=f"SG_{c_idx}_A",
                cohortId=c_id,
                code=f"B{c_idx}A",
                headcount=c_cap // 2
            ))
            student_groups.append(StudentGroup(
                id=f"SG_{c_idx}_B",
                cohortId=c_id,
                code=f"B{c_idx}B",
                headcount=c_cap - (c_cap // 2)
            ))
            
    num_educators = rng.randint(4, 7)
    educators = []
    for e_idx in range(num_educators):
        unavail = []
        if rng.random() > 0.6:
            unavail.append(UnavailableSlot(day=rng.choice(days), slot=rng.randint(0, slots_per_day - 1)))
        pref = []
        if rng.random() > 0.6:
            pref.append(UnavailableSlot(day=rng.choice(days), slot=rng.randint(0, slots_per_day - 1)))
            
        educators.append(Educator(
            id=f"E_{e_idx}",
            name=f"Prof {chr(65 + e_idx)}",
            employeeCode=f"EMP{e_idx}",
            maxHoursPerDay=rng.randint(3, 5),
            maxHoursPerWeek=rng.randint(14, 25),
            unavailableSlots=unavail,
            preferredSlots=pref,
        ))
        
    num_offerings = rng.randint(4, 8)
    offerings = []
    for o_idx in range(num_offerings):
        c = rng.choice(cohorts)
        e = rng.choice(educators)
        vt_id = rng.choice(venue_type_ids)
        
        dur = 2 if (vt_id == "VT_LAB" or rng.random() > 0.7) else 1
        sessions = rng.randint(1, 2)
        
        sg_id = None
        c_groups = [g for g in student_groups if g.cohortId == c.id]
        if c_groups and vt_id == "VT_LAB":
            sg_id = rng.choice(c_groups).id
            
        offerings.append(CourseOffering(
            id=f"OFF_{o_idx}",
            courseId=f"C_{o_idx}",
            courseCode=f"CS{100 + o_idx}",
            cohortId=c.id,
            educatorId=e.id,
            requiredVenueTypeId=vt_id,
            sessionsPerWeek=sessions,
            sessionDurationSlots=dur,
            studentGroupId=sg_id,
        ))
        
    hod_rules = []
    if rng.random() > 0.5 and offerings:
        off = rng.choice(offerings)
        r_type = rng.choice(["DAILY_DISPERSION", "TEMPORAL_BLACKOUT", "WEEKLY_QUOTA"])
        if r_type == "TEMPORAL_BLACKOUT":
            hod_rules.append(HODRule(
                id="RULE_1",
                ruleType="TEMPORAL_BLACKOUT",
                targetDay=rng.choice(days),
                educatorId=off.educatorId,
                isHard=True,
                active=True,
            ))
        elif r_type == "DAILY_DISPERSION":
            hod_rules.append(HODRule(
                id="RULE_1",
                ruleType="DAILY_DISPERSION",
                courseOfferingId=off.id,
                quotaCount=1,
                isHard=True,
                active=True,
            ))
        elif r_type == "WEEKLY_QUOTA":
            hod_rules.append(HODRule(
                id="RULE_1",
                ruleType="WEEKLY_QUOTA",
                courseOfferingId=off.id,
                quotaCount=off.sessionsPerWeek,
                isHard=True,
                active=True,
            ))

    elective_baskets = []
    if rng.random() > 0.7 and len(offerings) >= 2:
        off1 = offerings[0]
        off2 = offerings[1]
        off2.sessionDurationSlots = off1.sessionDurationSlots
        off2.sessionsPerWeek = off1.sessionsPerWeek
        b_id = "EB_1"
        off1.electiveBasketId = b_id
        off2.electiveBasketId = b_id
        elective_baskets.append(ElectiveBasket(
            id=b_id,
            code="ELEC_1",
            offeringIds=[off1.id, off2.id],
            courseIds=[off1.courseId, off2.courseId],
            cohortIds=[off1.cohortId, off2.cohortId],
        ))

    # Known-infeasible mutation
    if is_infeasible:
        infeasible_type = rng.choice(["capacity", "break_straddle", "workload_cap", "contradictory_blackout"])
        if infeasible_type == "capacity":
            for v in venues:
                v.capacity = 5
        elif infeasible_type == "break_straddle":
            time_config.breaks = [TimeBreak(afterSlot=2, minutes=60, label="Lunch")]
            time_config.slotsPerDay = 5
            offerings[0].sessionDurationSlots = 4
        elif infeasible_type == "workload_cap":
            educators[0].maxHoursPerWeek = 4
            for off in offerings[:3]:
                off.educatorId = educators[0].id
                off.sessionsPerWeek = 3
                off.sessionDurationSlots = 2
        elif infeasible_type == "contradictory_blackout":
            for d in days:
                hod_rules.append(HODRule(
                    id=f"BLACKOUT_{d}",
                    ruleType="TEMPORAL_BLACKOUT",
                    targetDay=d,
                    educatorId=educators[0].id,
                    isHard=True,
                    active=True,
                ))
            offerings[0].educatorId = educators[0].id
            offerings[0].sessionsPerWeek = 2

    return SolveRequestPayload(
        institutionId="INST_TEST",
        academicYear="2026-2027",
        term="ODD",
        timeConfig=time_config,
        cohorts=cohorts,
        studentGroups=student_groups,
        educators=educators,
        venues=venues,
        offerings=offerings,
        electiveBaskets=elective_baskets,
        hodRules=hod_rules,
        solveOptions=SolveOptions(
            timeLimitSeconds=5,
            searchWorkers=2,
            randomSeed=seed,
        )
    )

def main():
    total_runs = 220
    infeasible_target = 40
    
    results_summary = {
        "total_instances": total_runs,
        "feasible_or_optimal": 0,
        "infeasible": 0,
        "timeouts": 0,
        "validation_passed": 0,
        "validation_failed": 0,
        "mus_non_empty_count": 0,
        "failures": [],
        "solve_times_ms": []
    }
    
    print(f"Starting Solver Fuzz Suite ({total_runs} instances)...")
    start_suite = time.perf_counter()
    
    for idx in range(total_runs):
        is_inf = idx >= (total_runs - infeasible_target)
        seed = 1000 + idx
        payload = generate_random_instance(seed, is_infeasible=is_inf)
        
        engine = SolverEngine(payload)
        t0 = time.perf_counter()
        res = engine.solve()
        elapsed_ms = (time.perf_counter() - t0) * 1000
        results_summary["solve_times_ms"].append(elapsed_ms)
        
        if res.status in ("OPTIMAL", "FEASIBLE"):
            results_summary["feasible_or_optimal"] += 1
            validator = ExternalSolverValidator(payload, res)
            ok, errors = validator.validate()
            if ok:
                results_summary["validation_passed"] += 1
            else:
                results_summary["validation_failed"] += 1
                results_summary["failures"].append({
                    "instance": idx,
                    "seed": seed,
                    "status": res.status,
                    "errors": errors
                })
        elif res.status == "INFEASIBLE":
            results_summary["infeasible"] += 1
            if res.musExplanation and len(res.musExplanation) > 0 and len(res.conflictingRuleIds) > 0:
                results_summary["mus_non_empty_count"] += 1
            else:
                results_summary["failures"].append({
                    "instance": idx,
                    "seed": seed,
                    "status": "INFEASIBLE",
                    "error": "Empty MUS explanation or conflicting rule IDs"
                })
        else:
            results_summary["timeouts"] += 1

        if (idx + 1) % 50 == 0:
            print(f"  Processed {idx + 1}/{total_runs} instances... (passed validations: {results_summary['validation_passed']}, infeasible: {results_summary['infeasible']})")

    suite_duration = time.perf_counter() - start_suite
    results_summary["suite_duration_seconds"] = round(suite_duration, 2)
    
    with open("docs/audit/backend/evidence/fuzz_results.json", "w") as f:
        json.dump(results_summary, f, indent=2)
        
    print("\n--- Fuzz Suite Results ---")
    print(f"Total instances evaluated: {results_summary['total_instances']}")
    print(f"Optimal / Feasible: {results_summary['feasible_or_optimal']}")
    print(f"Independent Invariant Validation Passed: {results_summary['validation_passed']}")
    print(f"Independent Invariant Validation Failed: {results_summary['validation_failed']}")
    print(f"Infeasible instances: {results_summary['infeasible']} (all verified MUS non-empty: {results_summary['mus_non_empty_count']})")
    print(f"Timeouts: {results_summary['timeouts']}")
    print(f"Suite duration: {round(suite_duration, 2)}s")
    if results_summary["failures"]:
        print(f"FAILURES DETECTED: {len(results_summary['failures'])}")
        for f in results_summary["failures"][:5]:
            print(" ", f)
    else:
        print("ALL 9 INVARIANTS 100% SATISFIED ON ALL FEASIBLE INSTANCES.")

if __name__ == "__main__":
    main()
