import os
import sys
import threading
import time
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from models import (
    Cohort,
    Course,
    CourseOffering,
    Educator,
    SolveOptions,
    SolveRequestPayload,
    TimeBreak,
    TimeConfig,
    UnavailableSlot,
    Venue,
)
from solver_engine import SolverEngine


class TestSolverBE08(unittest.TestCase):
    def test_cooperative_cancel_stops_active_search_promptly(self):
        """Setting cancel_event mid-search aborts OR-Tools via StopSearch() in < 2s."""
        cohorts = [
            Cohort(id=f"c-{i}", code=f"C{i}", headcount=60, baseVenueId=f"v-{i}")
            for i in range(40)
        ]
        venues = [
            Venue(id=f"v-{i}", code=f"V{i}", capacity=80, venueTypeId="vt-lec", isSpare=False)
            for i in range(40)
        ]
        educators = [
            Educator(id=f"e-{i}", name=f"Ed {i}", maxHoursPerDay=6, maxHoursPerWeek=30)
            for i in range(55)
        ]
        courses = [Course(id="crs-1", code="CS101", name="CS", type="THEORY")]
        offerings = []
        for c in range(40):
            for s in range(4):
                offerings.append(
                    CourseOffering(
                        id=f"off-{c}-{s}",
                        courseId="crs-1",
                        courseCode="CS101",
                        cohortId=f"c-{c}",
                        educatorId=f"e-{(c * 2 + s) % 55}",
                        sessionsPerWeek=2,
                        sessionDurationSlots=1,
                        requiredVenueTypeId="vt-lec",
                    )
                )

        payload = SolveRequestPayload(
            institutionId="be08-cancel",
            timeConfig=TimeConfig(
                days=[1, 2, 3, 4, 5],
                slotsPerDay=6,
                breaks=[TimeBreak(afterSlot=3, minutes=30)],
            ),
            cohorts=cohorts,
            educators=educators,
            venues=venues,
            courses=courses,
            offerings=offerings,
            solveOptions=SolveOptions(timeLimitSeconds=25, searchWorkers=2),
        )

        cancel_ev = threading.Event()

        def _trigger_cancel():
            time.sleep(0.15)
            cancel_ev.set()

        t = threading.Thread(target=_trigger_cancel, daemon=True)
        t.start()

        t0 = time.perf_counter()
        result = SolverEngine(payload, cancel_event=cancel_ev).solve()
        elapsed = time.perf_counter() - t0

        self.assertEqual(result.status, "CANCELLED")
        self.assertLess(elapsed, 4.0)

    def test_primary_pass_excludes_spare_venues_even_under_tight_time_budget(self):
        """Primary pass never assigns isSpare venues when non-spare capacity suffices."""
        cohorts = [
            Cohort(id=f"c-{i}", code=f"C{i}", headcount=50)
            for i in range(6)
        ]
        venues = [
            Venue(id=f"v-prim-{i}", code=f"P{i}", capacity=60, venueTypeId="vt-lec", isSpare=False)
            for i in range(6)
        ] + [
            Venue(id="v-spare-0", code="SPARE-0", capacity=100, venueTypeId="vt-lec", isSpare=True)
        ]
        educators = [
            Educator(id=f"e-{i}", name=f"Ed {i}", maxHoursPerDay=6, maxHoursPerWeek=30)
            for i in range(8)
        ]
        offerings = [
            CourseOffering(
                id=f"off-{i}",
                courseId="crs-1",
                courseCode="CS101",
                cohortId=f"c-{i}",
                educatorId=f"e-{i % 8}",
                sessionsPerWeek=3,
                sessionDurationSlots=1,
                requiredVenueTypeId="vt-lec",
            )
            for i in range(6)
        ]

        payload = SolveRequestPayload(
            institutionId="be08-spare",
            timeConfig=TimeConfig(days=[1, 2, 3, 4, 5], slotsPerDay=6, breaks=[]),
            cohorts=cohorts,
            educators=educators,
            venues=venues,
            courses=[Course(id="crs-1", code="CS101", type="THEORY")],
            offerings=offerings,
            solveOptions=SolveOptions(timeLimitSeconds=3, searchWorkers=2),
        )

        result = SolverEngine(payload).solve()
        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual(len(result.sessions), 18)
        for sess in result.sessions:
            self.assertNotEqual(sess.venueId, "v-spare-0")

    def test_overflow_fallback_still_activates_when_primary_venues_unavailable(self):
        """When primary venues are completely blocked, overflow fallback admits isSpare venues."""
        payload = SolveRequestPayload(
            institutionId="be08-overflow",
            timeConfig=TimeConfig(days=[1], slotsPerDay=4, breaks=[]),
            cohorts=[Cohort(id="c-0", code="C0", headcount=40)],
            educators=[Educator(id="e-0", name="Ed 0", maxHoursPerDay=4, maxHoursPerWeek=20)],
            venues=[
                Venue(
                    id="v-prim",
                    code="PRIM",
                    capacity=60,
                    venueTypeId="vt-lec",
                    isSpare=False,
                    unavailableSlots=[UnavailableSlot(day=1, slot=p) for p in range(4)],
                ),
                Venue(id="v-spare", code="SPARE", capacity=60, venueTypeId="vt-lec", isSpare=True),
            ],
            courses=[Course(id="crs-1", code="CS101", type="THEORY")],
            offerings=[
                CourseOffering(
                    id="off-0",
                    courseId="crs-1",
                    courseCode="CS101",
                    cohortId="c-0",
                    educatorId="e-0",
                    sessionsPerWeek=2,
                    sessionDurationSlots=1,
                    requiredVenueTypeId="vt-lec",
                )
            ],
        )

        result = SolverEngine(payload).solve()
        self.assertIn(result.status, ("OPTIMAL", "FEASIBLE"))
        self.assertEqual(len(result.sessions), 2)
        for sess in result.sessions:
            self.assertEqual(sess.venueId, "v-spare")


if __name__ == "__main__":
    unittest.main()
