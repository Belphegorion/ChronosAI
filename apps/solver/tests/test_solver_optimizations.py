import os
import sys
import threading
import time
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "docs", "audit", "backend", "evidence")))

from starlette.testclient import TestClient

from main import app
from models import (
    Cohort,
    Course,
    CourseOffering,
    Educator,
    HODRule,
    HintSession,
    SoftWeights,
    SolveOptions,
    SolveRequestPayload,
    TimeBreak,
    TimeConfig,
    UnavailableSlot,
    Venue,
)
from solver_engine import SolverEngine
from solver_validator import ExternalSolverValidator


def _make_standard_payload(
    *,
    hod_rules=None,
    solve_options=None,
    warm_start=None,
    fixed_sessions=None,
    soft_weights=None,
) -> SolveRequestPayload:
    return SolveRequestPayload(
        institutionId="inst-opt-test",
        academicYear="2026-2027",
        term="ODD",
        timeConfig=TimeConfig(
            days=[1, 2, 3, 4, 5],
            slotsPerDay=7,
            breaks=[TimeBreak(afterSlot=4, minutes=45, label="Lunch")],
        ),
        cohorts=[
            Cohort(id="c1", code="CS-2A", headcount=60, baseVenueId="v1"),
            Cohort(id="c2", code="CS-3A", headcount=60, baseVenueId="v2"),
        ],
        educators=[
            Educator(id="e1", name="Dr. Alice", code="E1", maxHoursPerDay=5, maxHoursPerWeek=20),
            Educator(id="e2", name="Prof. Bob", code="E2", maxHoursPerDay=5, maxHoursPerWeek=20),
            Educator(id="e3", name="Dr. Carol", code="E3", maxHoursPerDay=5, maxHoursPerWeek=20),
        ],
        venues=[
            Venue(id="v1", code="CR-101", capacity=70, venueTypeId="LECTURE"),
            Venue(id="v2", code="CR-102", capacity=70, venueTypeId="LECTURE"),
            Venue(id="v3", code="LAB-201", capacity=70, venueTypeId="LAB"),
        ],
        courses=[
            Course(id="crs1", code="CS301", name="Algorithms", type="THEORY"),
            Course(id="crs2", code="CS302", name="OS", type="THEORY"),
            Course(id="crs3", code="CS303L", name="OS Lab", type="LAB"),
            Course(id="crs4", code="CS401", name="Compilers", type="THEORY"),
        ],
        offerings=[
            CourseOffering(
                id="off1",
                courseId="crs1",
                courseCode="CS301",
                cohortId="c1",
                educatorId="e1",
                sessionsPerWeek=3,
                sessionDurationSlots=1,
                requiredVenueTypeId="LECTURE",
            ),
            CourseOffering(
                id="off2",
                courseId="crs2",
                courseCode="CS302",
                cohortId="c1",
                educatorId="e2",
                sessionsPerWeek=2,
                sessionDurationSlots=1,
                requiredVenueTypeId="LECTURE",
            ),
            CourseOffering(
                id="off3",
                courseId="crs3",
                courseCode="CS303L",
                cohortId="c1",
                educatorId="e2",
                sessionsPerWeek=1,
                sessionDurationSlots=2,
                requiredVenueTypeId="LAB",
            ),
            CourseOffering(
                id="off4",
                courseId="crs4",
                courseCode="CS401",
                cohortId="c2",
                educatorId="e3",
                sessionsPerWeek=3,
                sessionDurationSlots=1,
                requiredVenueTypeId="LECTURE",
            ),
        ],
        hodRules=hod_rules or [],
        solveOptions=solve_options or SolveOptions(timeLimitSeconds=15, searchWorkers=2, randomSeed=42),
        warmStartSessions=warm_start or [],
        fixedSessions=fixed_sessions or [],
        softWeights=soft_weights or SoftWeights(),
    )


class TestSolverOptimizations(unittest.TestCase):
    def test_contiguous_block_single_session_honors_target_day_and_slot(self):
        rule = HODRule(
            id="rule-cb-single",
            ruleType="CONTIGUOUS_BLOCK",
            courseOfferingId="off3",
            targetDay=3,
            targetSlot=4,
            isHard=True,
        )
        payload = _make_standard_payload(hod_rules=[rule])
        result = SolverEngine(payload).solve()
        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        lab_sessions = [s for s in result.sessions if s.courseOfferingId == "off3"]
        self.assertEqual(len(lab_sessions), 1)
        self.assertEqual(lab_sessions[0].dayOfWeek, 3)
        self.assertEqual(lab_sessions[0].startSlotIndex, 4)

        valid, errors = ExternalSolverValidator(payload, result).validate()
        self.assertTrue(valid, f"Validation errors: {errors}")

    def test_all_five_hod_rule_types_and_validator(self):
        rules = [
            HODRule(
                id="r-blackout",
                ruleType="TEMPORAL_BLACKOUT",
                educatorId="e1",
                targetDay=1,
                isHard=True,
            ),
            HODRule(
                id="r-dispersion",
                ruleType="DAILY_DISPERSION",
                courseOfferingId="off1",
                quotaCount=1,
                isHard=True,
            ),
            HODRule(
                id="r-contiguous",
                ruleType="CONTIGUOUS_BLOCK",
                courseOfferingId="off2",
                targetDay=4,
                isHard=True,
            ),
            HODRule(
                id="r-quota",
                ruleType="WEEKLY_QUOTA",
                courseOfferingId="off4",
                quotaCount=3,
                isHard=True,
            ),
            HODRule(
                id="r-pref",
                ruleType="PREFERRED_TIMESLOT",
                courseOfferingId="off1",
                targetDay=2,
                targetSlot=1,
                isHard=False,
                weight=200.0,
            ),
        ]
        payload = _make_standard_payload(hod_rules=rules)
        result = SolverEngine(payload).solve()
        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))

        valid, errors = ExternalSolverValidator(payload, result).validate()
        self.assertTrue(valid, f"Validator failed: {errors}")

        # Verify e1 never on day 1
        e1_day1 = [s for s in result.sessions if s.educatorId == "e1" and s.dayOfWeek == 1]
        self.assertEqual(len(e1_day1), 0)

        # Verify off2 contiguous on day 4
        off2_sess = [s for s in result.sessions if s.courseOfferingId == "off2"]
        self.assertTrue(all(s.dayOfWeek == 4 for s in off2_sess))

    def test_random_seed_zero_determinism(self):
        p1 = _make_standard_payload(
            solve_options=SolveOptions(timeLimitSeconds=10, searchWorkers=1, randomSeed=0)
        )
        p2 = _make_standard_payload(
            solve_options=SolveOptions(timeLimitSeconds=10, searchWorkers=1, randomSeed=0)
        )
        r1 = SolverEngine(p1).solve()
        r2 = SolverEngine(p2).solve()
        self.assertIn(r1.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual([s.model_dump() for s in r1.sessions], [s.model_dump() for s in r2.sessions])
        self.assertIsNotNone(r1.metrics)
        self.assertGreater(r1.metrics.numVariables or 0, 0)
        self.assertGreater(r1.metrics.numConstraints or 0, 0)

    def test_warm_start_and_incremental_resolve_preserves_assignments(self):
        base_payload = _make_standard_payload()
        base_res = SolverEngine(base_payload).solve()
        self.assertIn(base_res.status, ("OPTIMAL", "FEASIBLE"))

        hints = [
            HintSession(
                courseOfferingId=s.courseOfferingId,
                venueId=s.venueId,
                dayOfWeek=s.dayOfWeek,
                startSlotIndex=s.startSlotIndex,
            )
            for s in base_res.sessions
        ]
        # Lock off4 sessions, soft-hint rest while adding new blackout rule on off1
        fixed = [h for h in hints if h.courseOfferingId == "off4"]
        new_rule = HODRule(
            id="r-new-blackout",
            ruleType="TEMPORAL_BLACKOUT",
            courseOfferingId="off1",
            targetDay=5,
            isHard=True,
        )
        inc_payload = _make_standard_payload(
            hod_rules=[new_rule],
            solve_options=SolveOptions(
                timeLimitSeconds=15,
                searchWorkers=2,
                randomSeed=42,
                incrementalMode=True,
                stabilityWeight=50.0,
            ),
            warm_start=hints,
            fixed_sessions=fixed,
        )
        inc_res = SolverEngine(inc_payload).solve()
        self.assertIn(inc_res.status, ("OPTIMAL", "FEASIBLE"))
        self.assertIsNotNone(inc_res.metrics)
        self.assertGreaterEqual(inc_res.metrics.retainedFromWarmStart or 0, len(fixed))

        valid, errors = ExternalSolverValidator(inc_payload, inc_res).validate()
        self.assertTrue(valid, f"Incremental validator errors: {errors}")

    def test_conflicting_hod_rules_extract_mus_core_ids(self):
        rules = [
            HODRule(
                id="rule-conflict-quota",
                ruleType="WEEKLY_QUOTA",
                courseOfferingId="off1",
                quotaCount=5,
                isHard=True,
            ),
            HODRule(
                id="rule-conflict-disp",
                ruleType="DAILY_DISPERSION",
                courseOfferingId="off1",
                quotaCount=0,  # Contradictory with requiring sessions!
                isHard=True,
            ),
        ]
        # Also make a cleaner conflict: blackout every active day 1..5 for off1
        all_day_blackouts = [
            HODRule(
                id=f"rule-blk-day-{d}",
                ruleType="TEMPORAL_BLACKOUT",
                courseOfferingId="off1",
                targetDay=d,
                isHard=True,
            )
            for d in [1, 2, 3, 4, 5]
        ]
        payload = _make_standard_payload(hod_rules=all_day_blackouts)
        res = SolverEngine(payload).solve()
        self.assertEqual(res.status, "INFEASIBLE")
        self.assertTrue(res.musExplanation and "Conflict" in res.musExplanation)
        self.assertTrue(len(res.conflictingRuleIds or []) > 0)

    def test_cooperative_cancellation_returns_cancelled(self):
        ev = threading.Event()
        ev.set()
        payload = _make_standard_payload()
        res = SolverEngine(payload, cancel_event=ev).solve()
        self.assertEqual(res.status, "CANCELLED")

    def test_async_jobs_readiness_and_metrics_endpoints(self):
        with TestClient(app) as client:
            ready = client.get("/health/ready")
            self.assertEqual(ready.status_code, 200)
            self.assertEqual(ready.json()["status"], "ready")

            payload = _make_standard_payload()
            payload.jobId = "test-job-async-001"
            sub = client.post("/jobs", json=payload.model_dump())
            self.assertEqual(sub.status_code, 202)
            self.assertEqual(sub.json()["jobId"], "test-job-async-001")

            final_data = None
            for _ in range(50):
                st = client.get("/jobs/test-job-async-001")
                self.assertEqual(st.status_code, 200)
                final_data = st.json()
                if final_data["status"] in ("SUCCEEDED", "FAILED", "CANCELLED", "TIMED_OUT"):
                    break
                time.sleep(0.05)

            self.assertIsNotNone(final_data)
            self.assertEqual(final_data["status"], "SUCCEEDED")
            self.assertIn(final_data["result"]["status"], ("OPTIMAL", "FEASIBLE"))

            metrics = client.get("/metrics")
            self.assertEqual(metrics.status_code, 200)
            self.assertIn("asquare_solver_requests_total", metrics.text)
            self.assertIn("asquare_solver_jobs_submitted_total", metrics.text)

            # Cancel non-existent returns 404
            missing = client.get("/jobs/nonexistent-job")
            self.assertEqual(missing.status_code, 404)


if __name__ == "__main__":
    unittest.main()
