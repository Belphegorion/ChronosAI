import sys
import os
import random
import time
from typing import Dict, List, Tuple, Any

# Ensure apps/solver is in python path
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

class ExternalSolverValidator:
    """
    Independent validator asserting all 9 timetable invariants
    directly against the output sessions and input payload.
    """
    def __init__(self, payload: SolveRequestPayload, result):
        self.payload = payload
        self.result = result
        self.time_config = payload.timeConfig
        self.days = sorted(self.time_config.days)
        self.slots_per_day = self.time_config.slotsPerDay
        self.breaks = self.time_config.breaks
        self.break_after_slots = {b.afterSlot for b in self.breaks}

        self.cohort_map = {c.id: c for c in payload.cohorts}
        self.student_group_map = {g.id: g for g in payload.studentGroups}
        self.educator_map = {e.id: e for e in payload.educators}
        self.venue_map = {v.id: v for v in payload.venues}
        self.offering_map = {o.id: o for o in payload.offerings}
        self.basket_map = {b.id: b for b in (payload.electiveBaskets or [])}

    def validate(self) -> Tuple[bool, List[str]]:
        if self.result.status not in ("OPTIMAL", "FEASIBLE"):
            return True, [] # Infeasible/Timeout is validated separately

        errors = []
        sessions = self.result.sessions

        # 1. Every session scheduled exactly once
        # Total expected units across all offerings:
        expected_units = sum(o.sessionsPerWeek for o in self.payload.offerings)
        if len(sessions) != expected_units:
            errors.append(f"Invariant 1 Violated: Expected {expected_units} sessions, found {len(sessions)}")

        # Count per offering
        offering_counts = {}
        for s in sessions:
            offering_counts[s.courseOfferingId] = offering_counts.get(s.courseOfferingId, 0) + 1
        for off in self.payload.offerings:
            count = offering_counts.get(off.id, 0)
            if count != off.sessionsPerWeek:
                errors.append(f"Invariant 1 Violated: Offering '{off.id}' expected {off.sessionsPerWeek} sessions, got {count}")

        # Check bounds & grid
        for i, s in enumerate(sessions):
            day = s.dayOfWeek if s.dayOfWeek is not None else s.day
            slot = s.startSlotIndex if s.startSlotIndex is not None else s.slot
            dur = s.durationSlots if s.durationSlots is not None else s.duration

            if day not in self.days:
                errors.append(f"Session {i} scheduled on invalid day {day}")
            if slot < 0 or slot + dur > self.slots_per_day:
                errors.append(f"Session {i} out of daily slot range: slot {slot}, dur {dur}, max {self.slots_per_day}")

            # 6. Multi-slot sessions never cross a day boundary or break
            for b_after in self.break_after_slots:
                if slot < b_after < slot + dur:
                    errors.append(f"Invariant 6 Violated: Session {i} (offering {s.courseOfferingId}) straddles break after slot {b_after}: slot [{slot}, {slot+dur})")

            # 5. Venue capacity >= enrolled; venue type matches requirement
            off = self.offering_map.get(s.courseOfferingId)
            venue = self.venue_map.get(s.venueId)
            if not venue:
                errors.append(f"Session {i} has unknown venue {s.venueId}")
            elif off:
                headcount = 0
                if off.studentGroupId and off.studentGroupId in self.student_group_map:
                    headcount = self.student_group_map[off.studentGroupId].headcount
                elif off.cohortId in self.cohort_map:
                    headcount = self.cohort_map[off.cohortId].headcount

                if venue.capacity < headcount:
                    errors.append(f"Invariant 5 Violated: Venue capacity {venue.capacity} < headcount {headcount} for session {i}")
                if venue.venueTypeId != off.requiredVenueTypeId:
                    errors.append(f"Invariant 5 Violated: Venue type '{venue.venueTypeId}' != required '{off.requiredVenueTypeId}' for session {i}")
                if off.pinnedVenueId and s.venueId != off.pinnedVenueId:
                    errors.append(f"Invariant 5 Violated: Pinned venue '{off.pinnedVenueId}' not respected, got '{s.venueId}'")

        # 2. No educator in two sessions in the same timeslot
        # Map: (educatorId, day, slot) -> list of session indices
        educator_grid = {}
        for idx, s in enumerate(sessions):
            day = s.dayOfWeek if s.dayOfWeek is not None else s.day
            slot = s.startSlotIndex if s.startSlotIndex is not None else s.slot
            dur = s.durationSlots if s.durationSlots is not None else s.duration
            for p in range(slot, slot + dur):
                key = (s.educatorId, day, p)
                educator_grid.setdefault(key, []).append(idx)
        for key, s_indices in educator_grid.items():
            if len(s_indices) > 1:
                errors.append(f"Invariant 2 Violated: Educator {key[0]} double-booked on day {key[1]} slot {key[2]} in sessions {s_indices}")

        # 3. No venue double-booked
        venue_grid = {}
        for idx, s in enumerate(sessions):
            day = s.dayOfWeek if s.dayOfWeek is not None else s.day
            slot = s.startSlotIndex if s.startSlotIndex is not None else s.slot
            dur = s.durationSlots if s.durationSlots is not None else s.duration
            for p in range(slot, slot + dur):
                key = (s.venueId, day, p)
                venue_grid.setdefault(key, []).append(idx)
        for key, s_indices in venue_grid.items():
            if len(s_indices) > 1:
                errors.append(f"Invariant 3 Violated: Venue {key[0]} double-booked on day {key[1]} slot {key[2]} in sessions {s_indices}")

        # 4. No cohort double-booked; student group rules respected
        cohort_core_grid = {}
        subgroup_grid = {}
        for idx, s in enumerate(sessions):
            off = self.offering_map.get(s.courseOfferingId)
            is_elective = off and (off.electiveBasketId or any(b for b in (self.payload.electiveBaskets or []) if off.id in (b.offeringIds or [])))
            day = s.dayOfWeek if s.dayOfWeek is not None else s.day
            slot = s.startSlotIndex if s.startSlotIndex is not None else s.slot
            dur = s.durationSlots if s.durationSlots is not None else s.duration

            for p in range(slot, slot + dur):
                if not s.studentGroupId:
                    if not is_elective:
                        cohort_core_grid.setdefault((s.cohortId, day, p), []).append(idx)
                else:
                    subgroup_grid.setdefault((s.studentGroupId, day, p), []).append(idx)

        for key, s_indices in cohort_core_grid.items():
            if len(s_indices) > 1:
                errors.append(f"Invariant 4 Violated: Cohort {key[0]} core lectures double-booked on day {key[1]} slot {key[2]} in sessions {s_indices}")

        for key, s_indices in subgroup_grid.items():
            if len(s_indices) > 1:
                errors.append(f"Invariant 4 Violated: StudentGroup {key[0]} double-booked on day {key[1]} slot {key[2]} in sessions {s_indices}")

        # Subgroup vs cohort core collision
        for group in self.payload.studentGroups:
            c_id = group.cohortId
            for day in self.days:
                for slot in range(self.slots_per_day):
                    core_sess = cohort_core_grid.get((c_id, day, slot), [])
                    sub_sess = subgroup_grid.get((group.id, day, slot), [])
                    if core_sess and sub_sess:
                        errors.append(f"Invariant 4 Violated: Subgroup {group.id} overlaps cohort {c_id} core session on day {day} slot {slot}")

        # 7. Educator unavailability, max hours/day, max hours/week
        educator_day_hours = {}
        educator_week_hours = {}
        for s in sessions:
            day = s.dayOfWeek if s.dayOfWeek is not None else s.day
            slot = s.startSlotIndex if s.startSlotIndex is not None else s.slot
            dur = s.durationSlots if s.durationSlots is not None else s.duration

            educator = self.educator_map.get(s.educatorId)
            if educator:
                for unavail in educator.unavailableSlots:
                    if unavail.day == day and slot <= unavail.slot < slot + dur:
                        errors.append(f"Invariant 7 Violated: Educator {educator.name} scheduled during unavailable slot (day {day}, slot {unavail.slot})")

                educator_day_hours[(s.educatorId, day)] = educator_day_hours.get((s.educatorId, day), 0) + dur
                educator_week_hours[s.educatorId] = educator_week_hours.get(s.educatorId, 0) + dur

        for (e_id, day), hours in educator_day_hours.items():
            e = self.educator_map.get(e_id)
            if e and hours > e.maxHoursPerDay:
                errors.append(f"Invariant 7 Violated: Educator {e.name} exceeded max hours/day ({hours} > {e.maxHoursPerDay}) on day {day}")

        for e_id, hours in educator_week_hours.items():
            e = self.educator_map.get(e_id)
            if e and hours > e.maxHoursPerWeek:
                errors.append(f"Invariant 7 Violated: Educator {e.name} exceeded max hours/week ({hours} > {e.maxHoursPerWeek})")

        # 8. HOD rules (Hard rules)
        hod_rules = self.payload.hodRules or self.payload.dynamicRules or []
        for rule in hod_rules:
            if not rule.active or not rule.isHard:
                continue

            if rule.ruleType == "TEMPORAL_BLACKOUT":
                target_day = rule.targetDay
                target_offering = rule.offeringId or rule.courseOfferingId
                target_educator = rule.educatorId
                for s in sessions:
                    day = s.dayOfWeek if s.dayOfWeek is not None else s.day
                    if day == target_day:
                        if target_offering and s.courseOfferingId == target_offering:
                            errors.append(f"Invariant 8 Violated: TEMPORAL_BLACKOUT violated for offering {target_offering} on day {target_day}")
                        elif target_educator and s.educatorId == target_educator:
                            errors.append(f"Invariant 8 Violated: TEMPORAL_BLACKOUT violated for educator {target_educator} on day {target_day}")

            elif rule.ruleType == "DAILY_DISPERSION":
                max_per_day = rule.quotaCount or rule.targetDuration or 1
                target_offering = rule.offeringId or rule.courseOfferingId
                if target_offering:
                    counts_per_day = {}
                    for s in sessions:
                        if s.courseOfferingId == target_offering:
                            day = s.dayOfWeek if s.dayOfWeek is not None else s.day
                            counts_per_day[day] = counts_per_day.get(day, 0) + 1
                    for day, cnt in counts_per_day.items():
                        if cnt > max_per_day:
                            errors.append(f"Invariant 8 Violated: DAILY_DISPERSION violated for offering {target_offering} on day {day} ({cnt} > {max_per_day})")

            elif rule.ruleType == "WEEKLY_QUOTA":
                target_offering = rule.offeringId or rule.courseOfferingId
                quota = rule.quotaCount
                if target_offering and quota is not None:
                    cnt = sum(1 for s in sessions if s.courseOfferingId == target_offering)
                    if cnt != quota:
                        errors.append(f"Invariant 8 Violated: WEEKLY_QUOTA violated for offering {target_offering} ({cnt} != {quota})")

            elif rule.ruleType == "CONTIGUOUS_BLOCK":
                target_offering = rule.offeringId or rule.courseOfferingId
                if target_offering:
                    off_sessions = [s for s in sessions if s.courseOfferingId == target_offering]
                    off_sessions.sort(key=lambda s: (s.dayOfWeek or s.day, s.startSlotIndex or s.slot))
                    if len(off_sessions) >= 2:
                        for k in range(0, len(off_sessions) - 1, 2):
                            s1 = off_sessions[k]
                            s2 = off_sessions[k+1]
                            d1 = s1.dayOfWeek or s1.day
                            d2 = s2.dayOfWeek or s2.day
                            p1 = s1.startSlotIndex or s1.slot
                            p2 = s2.startSlotIndex or s2.slot
                            dur1 = s1.durationSlots or s1.duration
                            v1 = s1.venueId
                            v2 = s2.venueId
                            if d1 != d2 or p2 != p1 + dur1 or v1 != v2:
                                errors.append(f"Invariant 8 Violated: CONTIGUOUS_BLOCK violated for {target_offering}: s1=({d1},{p1},{v1}), s2=({d2},{p2},{v2})")

        # 9. Elective Baskets share timeslots on distinct venues
        if self.payload.electiveBaskets:
            for basket in self.payload.electiveBaskets:
                basket_off_ids = set()
                if basket.offeringIds:
                    basket_off_ids.update(basket.offeringIds)
                for off in self.payload.offerings:
                    if off.electiveBasketId == basket.id:
                        basket_off_ids.add(off.id)

                b_sessions = [s for s in sessions if s.courseOfferingId in basket_off_ids]
                if b_sessions:
                    slot_groups = {}
                    for s in b_sessions:
                        day = s.dayOfWeek or s.day
                        slot = s.startSlotIndex or s.slot
                        slot_groups.setdefault((day, slot), []).append(s)

                    for (day, slot), group_sessions in slot_groups.items():
                        venues_in_slot = [s.venueId for s in group_sessions]
                        if len(venues_in_slot) != len(set(venues_in_slot)):
                            errors.append(f"Invariant 9 Violated: Elective basket {basket.id} shares venue on day {day} slot {slot}")

        return len(errors) == 0, errors
