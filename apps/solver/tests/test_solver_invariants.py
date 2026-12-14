"""
Asquare (A²) - Solver Invariants & Mathematical Constraint Tests
Verifies dynamic time configuration parameterization, break straddling prohibition,
elective basket synchronization, student group exclusivity, and Minimal Unsatisfiable Subset (MUS) extraction.
"""

import unittest
import sys
import os
import time

# Ensure apps/solver root is in python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from starlette.testclient import TestClient
from main import app
from models import (
    SolveRequestPayload,
    TimeConfig,
    TimeBreak,
    Cohort,
    StudentGroup,
    Educator,
    Venue,
    Course,
    CourseOffering,
    ElectiveBasket,
    HODRule,
)
from solver_engine import SolverEngine


class TestSolverInvariants(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def _create_base_payload(
        self,
        days=(1, 2, 3, 4, 5),
        slots_per_day=7,
        breaks=None,
    ) -> SolveRequestPayload:
        if breaks is None:
            breaks = [TimeBreak(afterSlot=4, minutes=60, label="Lunch Recess")]

        return SolveRequestPayload(
            institutionId="test-inst",
            academicYear="2026-2027",
            term="ODD",
            timeConfig=TimeConfig(
                days=list(days),
                slotsPerDay=slots_per_day,
                breaks=breaks,
            ),
            cohorts=[
                Cohort(id="cohort-1", code="CSE-3A", headcount=60),
                Cohort(id="cohort-2", code="CSE-3B", headcount=60),
            ],
            studentGroups=[
                StudentGroup(id="group-1", cohortId="cohort-1", code="CSE-3A-G1", headcount=30),
                StudentGroup(id="group-2", cohortId="cohort-1", code="CSE-3A-G2", headcount=30),
            ],
            educators=[
                Educator(id="edu-1", name="Prof. Alan Turing", code="EMP01", maxHoursPerDay=6, maxHoursPerWeek=20),
                Educator(id="edu-2", name="Prof. Ada Lovelace", code="EMP02", maxHoursPerDay=6, maxHoursPerWeek=20),
                Educator(id="edu-3", name="Prof. Claude Shannon", code="EMP03", maxHoursPerDay=6, maxHoursPerWeek=20),
            ],
            venues=[
                Venue(id="venue-lh1", code="LH-101", capacity=70, venueTypeId="lecture-hall"),
                Venue(id="venue-lh2", code="LH-102", capacity=70, venueTypeId="lecture-hall"),
                Venue(id="venue-lab1", code="LAB-101", capacity=40, venueTypeId="lab"),
                Venue(id="venue-lab2", code="LAB-102", capacity=40, venueTypeId="lab"),
            ],
            courses=[
                Course(id="c-algo", code="CS301", name="Algorithms", type="THEORY", requiredVenueTypeId="lecture-hall"),
                Course(id="c-dbms", code="CS302", name="DBMS", type="THEORY", requiredVenueTypeId="lecture-hall"),
                Course(id="c-lab", code="CS391", name="Computing Lab", type="LAB", requiredVenueTypeId="lab"),
            ],
            offerings=[
                CourseOffering(
                    id="off-1",
                    courseId="c-algo",
                    cohortId="cohort-1",
                    educatorId="edu-1",
                    sessionsPerWeek=3,
                    sessionDurationSlots=1,
                    requiredVenueTypeId="lecture-hall",
                ),
                CourseOffering(
                    id="off-2",
                    courseId="c-dbms",
                    cohortId="cohort-1",
                    educatorId="edu-2",
                    sessionsPerWeek=3,
                    sessionDurationSlots=1,
                    requiredVenueTypeId="lecture-hall",
                ),
                CourseOffering(
                    id="off-3",
                    courseId="c-lab",
                    cohortId="cohort-1",
                    studentGroupId="group-1",
                    educatorId="edu-3",
                    sessionsPerWeek=1,
                    sessionDurationSlots=2,
                    requiredVenueTypeId="lab",
                ),
            ],
            electiveBaskets=[],
            hodRules=[],
        )

    # -------------------------------------------------------------
    # 1. Distinct Time Configurations (>= 3 Grids)
    # -------------------------------------------------------------
    def test_grid_1_five_day_eight_slot_one_break(self):
        """Grid 1: 5-day, 8-slot grid with 1 break after Period 4."""
        payload = self._create_base_payload(
            days=[1, 2, 3, 4, 5],
            slots_per_day=8,
            breaks=[TimeBreak(afterSlot=4, minutes=60, label="Lunch Recess")],
        )
        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual(len(result.sessions), 7)  # 3 + 3 + 1

        # Verify no session straddles the break after slot 4
        for s in result.sessions:
            start = s.startSlotIndex
            end = start + s.durationSlots
            self.assertFalse(
                start < 4 < end,
                f"Session {s.courseOfferingId} straddles break: start={start}, end={end}",
            )
            self.assertLessEqual(end, 8)

    def test_grid_2_six_day_seven_slot_one_break(self):
        """Grid 2: 6-day, 7-slot grid with 1 break after Period 4."""
        payload = self._create_base_payload(
            days=[1, 2, 3, 4, 5, 6],
            slots_per_day=7,
            breaks=[TimeBreak(afterSlot=4, minutes=45, label="Lunch Break")],
        )
        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual(len(result.sessions), 7)

        # Check days used fall within 1..6
        for s in result.sessions:
            self.assertIn(s.dayOfWeek, [1, 2, 3, 4, 5, 6])
            self.assertLessEqual(s.startSlotIndex + s.durationSlots, 7)

    def test_grid_3_five_day_six_slot_two_breaks(self):
        """Grid 3: 5-day, 6-slot grid with 2 breaks: after Period 2 and after Period 4."""
        payload = self._create_base_payload(
            days=[1, 2, 3, 4, 5],
            slots_per_day=6,
            breaks=[
                TimeBreak(afterSlot=2, minutes=15, label="Tea Break"),
                TimeBreak(afterSlot=4, minutes=45, label="Lunch Break"),
            ],
        )
        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual(len(result.sessions), 7)

        # Verify no session straddles either break
        for s in result.sessions:
            start = s.startSlotIndex
            end = start + s.durationSlots
            # Check Break 1 (afterSlot=2)
            self.assertFalse(start < 2 < end, f"Session straddles break at 2: {start}..{end}")
            # Check Break 2 (afterSlot=4)
            self.assertFalse(start < 4 < end, f"Session straddles break at 4: {start}..{end}")
            self.assertLessEqual(end, 6)

    # -------------------------------------------------------------
    # 2. Break Straddling Prohibition & Room Continuity
    # -------------------------------------------------------------
    def test_multi_hour_lab_never_crosses_lunch(self):
        """Multi-slot (2-hour) sessions can never cross lunch recess or day ends."""
        payload = self._create_base_payload(
            days=[1, 2, 3, 4, 5],
            slots_per_day=7,
            breaks=[TimeBreak(afterSlot=4, minutes=60, label="Lunch Recess")],
        )
        # Add student group for cohort-2 and a 2-hour lab offering
        payload.studentGroups.append(
            StudentGroup(id="group-c2-1", cohortId="cohort-2", code="CSE-3B-G1", headcount=30)
        )
        payload.offerings.append(
            CourseOffering(
                id="off-lab-2",
                courseId="c-lab",
                cohortId="cohort-2",
                studentGroupId="group-c2-1",
                educatorId="edu-3",
                sessionsPerWeek=2,
                sessionDurationSlots=2,
                requiredVenueTypeId="lab",
            )
        )
        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))

        for s in result.sessions:
            if s.durationSlots > 1:
                start = s.startSlotIndex
                dur = s.durationSlots
                # Cannot cross break at afterSlot=4
                self.assertFalse(
                    start < 4 < start + dur,
                    f"Multi-hour session {s.courseOfferingId} crosses lunch! start={start}, dur={dur}",
                )
                # Slot 3 + 2 = 5 would cross 4, which is illegal
                self.assertNotEqual(start, 3)
                # Cannot exceed day boundary
                self.assertLessEqual(start + dur, 7)

    # -------------------------------------------------------------
    # 3. Elective Basket Synchronization Across Distinct Venues
    # -------------------------------------------------------------
    def test_elective_basket_synchronization(self):
        """Elective basket offerings share identical timeslots across distinct venues & educators."""
        payload = self._create_base_payload(days=[1, 2, 3, 4, 5], slots_per_day=7)

        # Elective courses
        payload.courses.extend([
            Course(id="c-elec1", code="CS401", name="Cloud Computing", requiredVenueTypeId="lecture-hall"),
            Course(id="c-elec2", code="CS402", name="Cybersecurity", requiredVenueTypeId="lecture-hall"),
        ])

        # Elective offerings
        off_elec1 = CourseOffering(
            id="off-elec-1",
            courseId="c-elec1",
            cohortId="cohort-1",
            educatorId="edu-1",
            electiveBasketId="basket-1",
            sessionsPerWeek=2,
            sessionDurationSlots=1,
            requiredVenueTypeId="lecture-hall",
        )
        off_elec2 = CourseOffering(
            id="off-elec-2",
            courseId="c-elec2",
            cohortId="cohort-1",
            educatorId="edu-2",
            electiveBasketId="basket-1",
            sessionsPerWeek=2,
            sessionDurationSlots=1,
            requiredVenueTypeId="lecture-hall",
        )
        payload.offerings.extend([off_elec1, off_elec2])

        # Register Elective Basket
        payload.electiveBaskets = [
            ElectiveBasket(
                id="basket-1",
                code="ELEC-BASKET-1",
                courseIds=["c-elec1", "c-elec2"],
                offeringIds=["off-elec-1", "off-elec-2"],
                cohortIds=["cohort-1"],
            )
        ]

        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))

        # Extract sessions for both electives
        elec1_sessions = [s for s in result.sessions if s.courseOfferingId == "off-elec-1"]
        elec2_sessions = [s for s in result.sessions if s.courseOfferingId == "off-elec-2"]

        self.assertEqual(len(elec1_sessions), 2)
        self.assertEqual(len(elec2_sessions), 2)

        # Timeslots must match exactly
        slots_1 = sorted([(s.dayOfWeek, s.startSlotIndex) for s in elec1_sessions])
        slots_2 = sorted([(s.dayOfWeek, s.startSlotIndex) for s in elec2_sessions])
        self.assertEqual(slots_1, slots_2, "Elective basket offerings do not share identical timeslots!")

        # Venues must be distinct for concurrent timeslots
        for s1 in elec1_sessions:
            for s2 in elec2_sessions:
                if s1.dayOfWeek == s2.dayOfWeek and s1.startSlotIndex == s2.startSlotIndex:
                    self.assertNotEqual(
                        s1.venueId,
                        s2.venueId,
                        "Electives in same basket cannot occupy the same venue!",
                    )
                    self.assertNotEqual(
                        s1.educatorId,
                        s2.educatorId,
                        "Electives in same basket cannot be taught by same educator!",
                    )

    # -------------------------------------------------------------
    # 4. Student Group Exclusivity (Lab Batch vs Core Lecture)
    # -------------------------------------------------------------
    def test_student_group_exclusivity(self):
        """Subgroup practical sessions can never overlap whole-cohort core lectures for same cohort."""
        payload = self._create_base_payload(days=[1, 2, 3, 4, 5], slots_per_day=7)

        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))

        # Separate core lectures from subgroup lab sessions for cohort-1
        cohort_core = [
            s for s in result.sessions
            if s.cohortId == "cohort-1" and s.studentGroupId is None
        ]
        subgroup_labs = [
            s for s in result.sessions
            if s.cohortId == "cohort-1" and s.studentGroupId == "group-1"
        ]

        # Verify zero overlap between any core lecture and subgroup lab
        for core in cohort_core:
            core_slots = set(range(core.startSlotIndex, core.startSlotIndex + core.durationSlots))
            for lab in subgroup_labs:
                if core.dayOfWeek == lab.dayOfWeek:
                    lab_slots = set(range(lab.startSlotIndex, lab.startSlotIndex + lab.durationSlots))
                    overlap = core_slots.intersection(lab_slots)
                    self.assertEqual(
                        len(overlap),
                        0,
                        f"Subgroup lab overlaps core lecture on day {core.dayOfWeek} at slots {overlap}!",
                    )

    # -------------------------------------------------------------
    # 5. Minimal Unsatisfiable Subset (MUS) Extractor
    # -------------------------------------------------------------
    def test_mus_extractor_on_infeasible_configuration(self):
        """Intentionally infeasible configuration returns INFEASIBLE with MUS explanation within 300ms."""
        payload = self._create_base_payload()

        # Severely restrict educator workload: capped at 2 hours per week
        # But offering off-1 requires 3 hours (3 sessions x 1 hr)
        payload.educators[0].maxHoursPerWeek = 2

        start_time = time.perf_counter()
        engine = SolverEngine(payload)
        result = engine.solve()
        elapsed_ms = (time.perf_counter() - start_time) * 1000

        self.assertEqual(result.status, "INFEASIBLE")
        self.assertIsNotNone(result.musExplanation)
        self.assertIn("Conflict", result.musExplanation)
        # Asserts minimal core isolates the exact conflicting pair without duplicate rule IDs
        self.assertEqual(result.conflictingRuleIds, ["off-1", "edu-1"])
        self.assertLess(elapsed_ms, 300, f"MUS extraction took {elapsed_ms:.1f}ms, exceeding 300ms SLA!")

    # -------------------------------------------------------------
    # 6. Dynamic HOD Rules: CONTIGUOUS_BLOCK & Soft Bounds
    # -------------------------------------------------------------
    def test_contiguous_block_rule(self):
        """CONTIGUOUS_BLOCK rule forces consecutive periods on identical day in identical room."""
        payload = self._create_base_payload(days=[1, 2, 3, 4, 5], slots_per_day=7)
        payload.offerings[0].sessionsPerWeek = 2
        payload.hodRules = [
            HODRule(
                id="rule-contig-1",
                ruleType="CONTIGUOUS_BLOCK",
                offeringId="off-1",
                isHard=True,
            )
        ]

        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        off1_sessions = [s for s in result.sessions if s.courseOfferingId == "off-1"]
        self.assertEqual(len(off1_sessions), 2)
        s0, s1 = off1_sessions[0], off1_sessions[1]

        # Must be on the exact same day
        self.assertEqual(s0.dayOfWeek, s1.dayOfWeek)
        # Must be consecutive periods: s1.startSlotIndex == s0.startSlotIndex + 1
        self.assertEqual(s1.startSlotIndex, s0.startSlotIndex + 1)
        # Must occupy the exact same room
        self.assertEqual(s0.venueId, s1.venueId)

    def test_soft_hod_rule_remains_feasible(self):
        """Soft HOD rule (isHard=False) does not force infeasibility when conflict arises."""
        payload = self._create_base_payload(days=[1, 2, 3, 4, 5], slots_per_day=7)
        # off-1 requires 5 sessions (1 per day across 5 days)
        payload.offerings[0].sessionsPerWeek = 5
        # Soft blackout on Day 1: A hard rule would be mathematically impossible (needs 5 sessions on 4 days),
        # but because isHard=False, the solver accepts the penalty and remains FEASIBLE.
        payload.hodRules = [
            HODRule(
                id="rule-soft-blackout",
                ruleType="TEMPORAL_BLACKOUT",
                offeringId="off-1",
                targetDay=1,
                isHard=False,
                weight=50.0,
            )
        ]

        engine = SolverEngine(payload)
        result = engine.solve()

        # Must remain feasible because rule is soft!
        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertTrue(len(result.sessions) > 0)

    # -------------------------------------------------------------
    # 7. Multi-Cohort Elective Baskets & Subgroup Exclusivity
    # -------------------------------------------------------------
    def test_multi_cohort_elective_basket_core_and_subgroup_exclusivity(self):
        """Elective basket prevents core lectures and subgroup labs across ALL participating cohorts."""
        payload = self._create_base_payload(days=[1, 2, 3, 4, 5], slots_per_day=7)

        # Add offerings for elective basket spanning Cohort 1 and Cohort 2
        off_elec_c1 = CourseOffering(
            id="off-eb-c1",
            courseId="c-algo",
            cohortId="cohort-1",
            educatorId="edu-1",
            electiveBasketId="basket-multi",
            sessionsPerWeek=1,
            sessionDurationSlots=1,
            requiredVenueTypeId="lecture-hall",
        )
        off_elec_c2 = CourseOffering(
            id="off-eb-c2",
            courseId="c-dbms",
            cohortId="cohort-2",
            educatorId="edu-2",
            electiveBasketId="basket-multi",
            sessionsPerWeek=1,
            sessionDurationSlots=1,
            requiredVenueTypeId="lecture-hall",
        )
        # Add a whole-cohort core lecture for Cohort 2
        off_core_c2 = CourseOffering(
            id="off-core-c2",
            courseId="c-algo",
            cohortId="cohort-2",
            educatorId="edu-3",
            sessionsPerWeek=2,
            sessionDurationSlots=1,
            requiredVenueTypeId="lecture-hall",
        )
        payload.offerings.extend([off_elec_c1, off_elec_c2, off_core_c2])
        payload.electiveBaskets = [
            ElectiveBasket(
                id="basket-multi",
                code="EB-MULTI",
                courseIds=["c-algo", "c-dbms"],
                offeringIds=["off-eb-c1", "off-eb-c2"],
                cohortIds=["cohort-1", "cohort-2"],
            )
        ]

        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))

        # Find elective basket slot
        eb_c1 = next(s for s in result.sessions if s.courseOfferingId == "off-eb-c1")
        eb_c2 = next(s for s in result.sessions if s.courseOfferingId == "off-eb-c2")

        # Must synchronize
        self.assertEqual(eb_c1.dayOfWeek, eb_c2.dayOfWeek)
        self.assertEqual(eb_c1.startSlotIndex, eb_c2.startSlotIndex)

        # Neither Cohort 1 nor Cohort 2 can have core lectures during the basket slot
        c1_cores = [s for s in result.sessions if s.cohortId == "cohort-1" and s.studentGroupId is None and s.courseOfferingId not in ("off-eb-c1", "off-eb-c2")]
        c2_cores = [s for s in result.sessions if s.cohortId == "cohort-2" and s.studentGroupId is None and s.courseOfferingId not in ("off-eb-c1", "off-eb-c2")]

        for core in c1_cores:
            if core.dayOfWeek == eb_c1.dayOfWeek:
                self.assertNotEqual(core.startSlotIndex, eb_c1.startSlotIndex)

        for core in c2_cores:
            if core.dayOfWeek == eb_c2.dayOfWeek:
                self.assertNotEqual(
                    core.startSlotIndex,
                    eb_c2.startSlotIndex,
                    f"Cohort 2 core lecture clashes with multi-cohort elective basket on day {core.dayOfWeek} slot {core.startSlotIndex}!",
                )

        # Subgroup lab in Cohort 1 cannot overlap the elective basket
        c1_labs = [s for s in result.sessions if s.cohortId == "cohort-1" and s.studentGroupId == "group-1"]
        for lab in c1_labs:
            if lab.dayOfWeek == eb_c1.dayOfWeek:
                lab_slots = range(lab.startSlotIndex, lab.startSlotIndex + lab.durationSlots)
                self.assertNotIn(
                    eb_c1.startSlotIndex,
                    lab_slots,
                    "Subgroup lab session overlaps elective basket timeslot!",
                )

    # -------------------------------------------------------------
    # 8. FastAPI POST /solve Endpoint Integration
    # -------------------------------------------------------------
    def test_fastapi_post_solve_endpoint(self):
        """FastAPI POST /solve endpoint receives payload and returns full SolveResult."""
        payload = self._create_base_payload()
        payload_dict = payload.model_dump()

        response = self.client.post("/solve", json=payload_dict)
        self.assertEqual(response.status_code, 200)

        data = response.json()
        self.assertIn(data["status"], ("OPTIMAL", "FEASIBLE"))
        self.assertIn("sessions", data)
        self.assertIn("metrics", data)
        self.assertGreater(len(data["sessions"]), 0)

    # -------------------------------------------------------------
    # 9. Spare / Overflow / Backup Venues
    # -------------------------------------------------------------
    def test_spare_venue_reserved_when_primary_available(self):
        """Solver prefers primary venues and keeps spare venues free when primary capacity suffices."""
        payload = self._create_base_payload(days=[1, 2, 3, 4, 5], slots_per_day=7)
        payload.venues = [
            Venue(id="venue-lh1", code="LH-101", capacity=70, venueTypeId="lecture-hall", isSpare=False),
            Venue(id="venue-lh-spare", code="LH-SPARE", capacity=70, venueTypeId="lecture-hall", isSpare=True),
            Venue(id="venue-lab1", code="LAB-101", capacity=40, venueTypeId="lab", isSpare=False),
        ]

        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual(len(result.sessions), 7)
        # All lecture sessions should stay in primary LH-101, leaving LH-SPARE untouched
        for s in result.sessions:
            self.assertNotEqual(s.venueId, "venue-lh-spare")

    def test_spare_venue_utilized_during_maintenance_or_overflow(self):
        """Solver seamlessly utilizes spare venues when primary venue is under maintenance."""
        from models import UnavailableSlot

        payload = self._create_base_payload(days=[1], slots_per_day=4, breaks=[])
        # Single primary lecture hall blocked on all slots of Day 1 (maintenance!)
        blocked_slots = [UnavailableSlot(day=1, slot=idx) for idx in range(4)]
        payload.venues = [
            Venue(
                id="venue-lh1",
                code="LH-101",
                capacity=70,
                venueTypeId="lecture-hall",
                isSpare=False,
                unavailableSlots=blocked_slots,
            ),
            Venue(
                id="venue-lh-spare",
                code="LH-SPARE",
                capacity=70,
                venueTypeId="lecture-hall",
                isSpare=True,
            ),
            Venue(id="venue-lab1", code="LAB-101", capacity=40, venueTypeId="lab", isSpare=False),
        ]
        # 2 sessions on Day 1 needing lecture-hall
        payload.offerings = [
            CourseOffering(
                id="off-1",
                courseId="c-algo",
                cohortId="cohort-1",
                educatorId="edu-1",
                sessionsPerWeek=1,
                sessionDurationSlots=1,
                requiredVenueTypeId="lecture-hall",
            ),
            CourseOffering(
                id="off-2",
                courseId="c-dbms",
                cohortId="cohort-1",
                educatorId="edu-2",
                sessionsPerWeek=1,
                sessionDurationSlots=1,
                requiredVenueTypeId="lecture-hall",
            ),
        ]

        engine = SolverEngine(payload)
        result = engine.solve()

        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual(len(result.sessions), 2)
        for s in result.sessions:
            self.assertEqual(s.venueId, "venue-lh-spare")


if __name__ == "__main__":
    unittest.main()

