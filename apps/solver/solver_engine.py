"""
ChronosAI - Parameterized CP-SAT Timetable Solver Engine
Google OR-Tools CP-SAT discrete optimization engine without any hardcoded matrix dimensions.
Enforces dynamic grids, break intervals, room continuity, elective baskets, student group exclusivity,
educator availability, venue capacity, HOD rules, and extracts Minimal Unsatisfiable Subsets (MUS).
"""

import time
import gc
from typing import Dict, List, Tuple, Any, Optional, Set
from ortools.sat.python import cp_model

from models import (
    SolveRequestPayload,
    SolveResult,
    SolveResultSession,
    SolverMetrics,
    CourseOffering,
    Educator,
    Venue,
    Cohort,
    StudentGroup,
    ElectiveBasket,
    HODRule,
)


class SolverEngine:
    """Discrete optimization engine executing CP-SAT timetable synthesis."""

    def __init__(self, payload: SolveRequestPayload):
        self.payload = payload
        self.time_config = payload.timeConfig
        self.days = sorted(self.time_config.days)
        self.slots_per_day = self.time_config.slotsPerDay
        self.breaks = self.time_config.breaks

        # Lookup tables
        self.cohort_map: Dict[str, Cohort] = {c.id: c for c in payload.cohorts}
        self.student_group_map: Dict[str, StudentGroup] = {g.id: g for g in payload.studentGroups}
        self.educator_map: Dict[str, Educator] = {e.id: e for e in payload.educators}
        self.venue_map: Dict[str, Venue] = {v.id: v for v in payload.venues}
        self.offering_map: Dict[str, CourseOffering] = {o.id: o for o in payload.offerings}
        self.rule_map: Dict[str, HODRule] = {
            r.id: r for r in (payload.hodRules or payload.dynamicRules or [])
        }

        # Cache for breaks: afterSlot is 1-indexed (break sits between slot afterSlot-1 and afterSlot)
        self.break_after_slots: Set[int] = {b.afterSlot for b in self.breaks}

    def _is_valid_start_slot(self, duration: int, slot: int) -> bool:
        """
        Determines if a session of `duration` slots can start at 0-indexed `slot`.
        Hard Invariant: Multi-slot sessions can NEVER straddle break intervals or day ends.
        """
        if slot < 0 or slot + duration > self.slots_per_day:
            return False

        # Break occurs after period `b.afterSlot` (between 0-indexed b.afterSlot-1 and b.afterSlot).
        # A straddle occurs if start_slot < b.afterSlot and (start_slot + duration) > b.afterSlot.
        for break_after in self.break_after_slots:
            if slot < break_after < slot + duration:
                return False

        return True

    def _get_valid_starts(self, duration: int) -> List[Tuple[int, int]]:
        """Returns all valid (day, start_slot) coordinates for a given session duration."""
        valid_starts = []
        for day in self.days:
            for slot in range(self.slots_per_day):
                if self._is_valid_start_slot(duration, slot):
                    valid_starts.append((day, slot))
        return valid_starts

    def _get_candidate_venues(self, offering: CourseOffering) -> List[Venue]:
        """
        Identifies suitable venues matching required venue type and seating capacity.
        Respects pinned venue if designated.
        """
        # Determine headcount
        headcount = 0
        if offering.studentGroupId and offering.studentGroupId in self.student_group_map:
            headcount = self.student_group_map[offering.studentGroupId].headcount
        elif offering.cohortId in self.cohort_map:
            headcount = self.cohort_map[offering.cohortId].headcount

        if offering.pinnedVenueId:
            pinned = self.venue_map.get(offering.pinnedVenueId)
            if pinned and pinned.capacity >= headcount:
                return [pinned]
            return []

        candidates = []
        for v in self.payload.venues:
            if v.venueTypeId == offering.requiredVenueTypeId and v.capacity >= headcount:
                candidates.append(v)
        return candidates

    def solve(self) -> SolveResult:
        """Executes CP-SAT timetable optimization and returns SolveResult."""
        gc_was_enabled = gc.isenabled()
        if gc_was_enabled:
            gc.disable()
        try:
            return self._solve_internal()
        finally:
            if gc_was_enabled:
                gc.enable()

    def _solve_internal(self) -> SolveResult:
        start_time = time.perf_counter()

        # Pre-check 1: Validate venue candidates for each offering
        for offering in self.payload.offerings:
            headcount = 0
            if offering.studentGroupId and offering.studentGroupId in self.student_group_map:
                headcount = self.student_group_map[offering.studentGroupId].headcount
            elif offering.cohortId in self.cohort_map:
                headcount = self.cohort_map[offering.cohortId].headcount

            candidates = self._get_candidate_venues(offering)
            if not candidates:
                solve_time_ms = round((time.perf_counter() - start_time) * 1000, 2)
                course_label = offering.courseCode or offering.courseId or offering.id
                rule_id = f"offering-{offering.id}-venue-suitability"
                explanation = (
                    f"Infeasible Venue Requirement: Offering '{course_label}' for cohort '{offering.cohortId}' "
                    f"requires venue type '{offering.requiredVenueTypeId}' with capacity >= {headcount}, "
                    f"but no suitable venue exists in the institution configuration."
                )
                return SolveResult(
                    status="INFEASIBLE",
                    solveTimeMs=solve_time_ms,
                    objectiveValue=0.0,
                    gapPercent=0.0,
                    sessions=[],
                    metrics=SolverMetrics(
                        status="INFEASIBLE",
                        solveTimeMs=solve_time_ms,
                        objectiveValue=0.0,
                        gapPercent=0.0,
                    ),
                    musExplanation=explanation,
                    conflictingRuleIds=[rule_id],
                    musCoreRuleIds=[rule_id],
                )

            # Pre-check 2: Validate that session duration fits unbroken within daily slots
            valid_starts = self._get_valid_starts(offering.sessionDurationSlots)
            if not valid_starts:
                solve_time_ms = round((time.perf_counter() - start_time) * 1000, 2)
                course_label = offering.courseCode or offering.courseId or offering.id
                rule_id = f"offering-{offering.id}-break-straddle"
                explanation = (
                    f"Infeasible Time Structure: Offering '{course_label}' requires session duration of "
                    f"{offering.sessionDurationSlots} slots, which cannot fit into any day without "
                    f"straddling break intervals or exceeding daily slots ({self.slots_per_day})."
                )
                return SolveResult(
                    status="INFEASIBLE",
                    solveTimeMs=solve_time_ms,
                    objectiveValue=0.0,
                    gapPercent=0.0,
                    sessions=[],
                    metrics=SolverMetrics(
                        status="INFEASIBLE",
                        solveTimeMs=solve_time_ms,
                        objectiveValue=0.0,
                        gapPercent=0.0,
                    ),
                    musExplanation=explanation,
                    conflictingRuleIds=[rule_id],
                    musCoreRuleIds=[rule_id],
                )

        # Pre-check 3: Validate educator weekly workload capacity vs assigned offerings
        for educator in self.payload.educators:
            assigned_offerings = [
                o for o in self.payload.offerings if o.educatorId == educator.id
            ]
            min_required_hours = sum(
                o.sessionsPerWeek * o.sessionDurationSlots for o in assigned_offerings
            )
            if min_required_hours > educator.maxHoursPerWeek:
                solve_time_ms = round((time.perf_counter() - start_time) * 1000, 2)
                conflicting_rule_ids = [o.id for o in assigned_offerings] + [educator.id]
                labels = [
                    f"Offering '{o.courseCode or o.courseId or o.id}' allocation ({o.sessionsPerWeek} session(s) x {o.sessionDurationSlots} hr)"
                    for o in assigned_offerings
                ] + [
                    f"Educator '{educator.name}' weekly workload cap ({educator.maxHoursPerWeek} hrs)"
                ]
                explanation = f"Conflict detected among the following constraints: {'; '.join(labels)}."
                return SolveResult(
                    status="INFEASIBLE",
                    solveTimeMs=solve_time_ms,
                    objectiveValue=0.0,
                    gapPercent=0.0,
                    sessions=[],
                    metrics=SolverMetrics(
                        status="INFEASIBLE",
                        solveTimeMs=solve_time_ms,
                        objectiveValue=0.0,
                        gapPercent=0.0,
                    ),
                    musExplanation=explanation,
                    conflictingRuleIds=conflicting_rule_ids,
                    musCoreRuleIds=conflicting_rule_ids,
                )

        # Build CP-SAT Model
        model = cp_model.CpModel()

        # Assumptions registry for MUS extraction
        assumptions: List[Any] = []
        assumption_metadata: Dict[str, Dict[str, Any]] = {}

        # Cache educator unavailable slots: set of (educatorId, day, slot)
        educator_unavail: Set[Tuple[str, int, int]] = set()
        for e in self.payload.educators:
            for s in e.unavailableSlots:
                educator_unavail.add((e.id, s.day, s.slot))

        # Cache venue unavailable slots: set of (venueId, day, slot)
        venue_unavail: Set[Tuple[str, int, int]] = set()
        for v in self.payload.venues:
            for s in v.unavailableSlots:
                venue_unavail.add((v.id, s.day, s.slot))

        # Cache educator preferred slots: set of (educatorId, day, slot)
        educator_prefs: Set[Tuple[str, int, int]] = set()
        for e in self.payload.educators:
            for s in e.preferredSlots:
                educator_prefs.add((e.id, s.day, s.slot))

        # Build elective basket to offering mappings
        offering_to_basket: Dict[str, str] = {}
        basket_to_offerings: Dict[str, List[CourseOffering]] = {}
        for basket in (self.payload.electiveBaskets or []):
            b_offs = []
            for off in self.payload.offerings:
                in_basket = False
                if off.electiveBasketId == basket.id:
                    in_basket = True
                elif basket.offeringIds and off.id in basket.offeringIds:
                    in_basket = True
                elif not basket.offeringIds and not off.electiveBasketId and basket.courseIds and off.courseId in basket.courseIds:
                    in_basket = True

                if in_basket:
                    b_offs.append(off)
                    offering_to_basket[off.id] = basket.id
            basket_to_offerings[basket.id] = b_offs

        # Decision Variables: X[unit_key, venue_id, day, slot]
        x_vars: Dict[Tuple[str, int, str, int, int], Any] = {}
        # Index lookups:
        units_by_educator_slot: Dict[Tuple[str, int, int], List[Any]] = {}
        units_by_venue_slot: Dict[Tuple[str, int, int], List[Any]] = {}
        units_by_cohort_core_slot: Dict[Tuple[str, int, int], List[Any]] = {}
        units_by_subgroup_slot: Dict[Tuple[str, int, int], List[Any]] = {}
        units_by_offering_day: Dict[Tuple[str, int], List[Any]] = {}
        starts_by_offering_slot: Dict[Tuple[str, int, int], List[Any]] = {}
        units_by_educator_weekly: Dict[str, List[Tuple[int, Any]]] = {}
        units_by_educator_day: Dict[Tuple[str, int], List[Tuple[int, Any]]] = {}
        spare_venue_vars: List[Any] = []

        for offering in self.payload.offerings:
            dur = offering.sessionDurationSlots
            candidates = self._get_candidate_venues(offering)
            valid_starts = self._get_valid_starts(dur)

            # Register offering assumption for MUS
            lit_name = f"offering_alloc_{offering.id}"
            a_off = model.NewBoolVar(lit_name)
            assumptions.append(a_off)
            course_name = offering.courseCode or offering.courseId or offering.id
            assumption_metadata[lit_name] = {
                "type": "OFFERING",
                "id": offering.id,
                "label": f"Offering '{course_name}' allocation ({offering.sessionsPerWeek} session(s) x {dur} hr)",
                "offeringId": offering.id,
                "educatorId": offering.educatorId,
                "cohortId": offering.cohortId,
            }

            is_elective = offering.id in offering_to_basket

            for k in range(offering.sessionsPerWeek):
                unit_vars = []

                for venue in candidates:
                    for day, slot in valid_starts:
                        # Check educator & venue availability across all covered slots: [slot, slot + dur - 1]
                        is_blocked = False
                        for offset in range(dur):
                            active_slot = slot + offset
                            if (offering.educatorId, day, active_slot) in educator_unavail:
                                is_blocked = True
                                break
                            if (venue.id, day, active_slot) in venue_unavail:
                                is_blocked = True
                                break

                        if is_blocked:
                            continue

                        var_name = f"X_{offering.id[:8]}_{k}_{venue.id[:6]}_{day}_{slot}"
                        x_var = model.NewBoolVar(var_name)
                        x_vars[(offering.id, k, venue.id, day, slot)] = x_var
                        unit_vars.append(x_var)
                        if venue.isSpare:
                            spare_venue_vars.append(x_var)
                        units_by_educator_weekly.setdefault(offering.educatorId, []).append((dur, x_var))
                        units_by_educator_day.setdefault((offering.educatorId, day), []).append((dur, x_var))

                        # Register in lookup maps for each active period [slot, slot + dur - 1]
                        for offset in range(dur):
                            active_slot = slot + offset
                            # Educator zero double-booking
                            e_key = (offering.educatorId, day, active_slot)
                            units_by_educator_slot.setdefault(e_key, []).append(x_var)

                            # Venue zero room collision
                            v_key = (venue.id, day, active_slot)
                            units_by_venue_slot.setdefault(v_key, []).append(x_var)

                            # Cohort core vs subgroup exclusivity vs elective baskets
                            if not offering.studentGroupId:
                                if not is_elective:
                                    # Regular whole-cohort core lecture
                                    c_key = (offering.cohortId, day, active_slot)
                                    units_by_cohort_core_slot.setdefault(c_key, []).append(x_var)
                            else:
                                g_key = (offering.studentGroupId, day, active_slot)
                                units_by_subgroup_slot.setdefault(g_key, []).append(x_var)

                        # Register offering-day starts
                        d_key = (offering.id, day)
                        units_by_offering_day.setdefault(d_key, []).append(x_var)

                        # Register starts for basket synchronization
                        s_key = (offering.id, day, slot)
                        starts_by_offering_slot.setdefault(s_key, []).append(x_var)

                # Invariant 1: Mandatory Session Assignment (Every unit must be scheduled exactly once)
                if unit_vars:
                    model.Add(sum(unit_vars) == 1).OnlyEnforceIf(a_off)
                else:
                    model.Add(0 == 1).OnlyEnforceIf(a_off)

            # Daily dispersion for same offering: at most 1 session per day if sessionsPerWeek <= days count,
            # unless a CONTIGUOUS_BLOCK rule is explicitly configured for this offering.
            contiguous_rule_targets = {
                r.offeringId or r.courseOfferingId
                for r in (self.payload.hodRules or self.payload.dynamicRules or [])
                if r.ruleType == "CONTIGUOUS_BLOCK" and r.active is not False
            }
            if offering.sessionsPerWeek <= len(self.days) and offering.id not in contiguous_rule_targets:
                for day in self.days:
                    day_starts = units_by_offering_day.get((offering.id, day), [])
                    if day_starts:
                        model.Add(sum(day_starts) <= 1)

        # Invariant 2: Educator Non-Overlap (Zero Double-Booking)
        for (educator_id, day, slot), active_list in units_by_educator_slot.items():
            if len(active_list) > 1:
                model.Add(sum(active_list) <= 1)

        # Invariant 3: Venue Non-Overlap (Zero Room Collision)
        for (venue_id, day, slot), active_list in units_by_venue_slot.items():
            if len(active_list) > 1:
                model.Add(sum(active_list) <= 1)

        # Invariant 4 & Invariant 8: Cohort Core and Subgroup Exclusivity
        # 1. Whole-cohort core lectures cannot overlap each other
        for (cohort_id, day, slot), core_list in units_by_cohort_core_slot.items():
            if len(core_list) > 1:
                model.Add(sum(core_list) <= 1)

        # 2. Subgroups within the same student group cannot overlap each other
        for (group_id, day, slot), sub_list in units_by_subgroup_slot.items():
            if len(sub_list) > 1:
                model.Add(sum(sub_list) <= 1)

        # 3. Subgroup lab session can NEVER overlap whole-cohort core lecture for the same cohort
        for group in self.payload.studentGroups:
            cohort_id = group.cohortId
            for day in self.days:
                for slot in range(self.slots_per_day):
                    core_list = units_by_cohort_core_slot.get((cohort_id, day, slot), [])
                    sub_list = units_by_subgroup_slot.get((group.id, day, slot), [])
                    if core_list and sub_list:
                        model.Add(sum(core_list) + sum(sub_list) <= 1)

        # Invariant 7: Elective Basket Synchronization Across Distinct Venues
        if self.payload.electiveBaskets:
            for basket in self.payload.electiveBaskets:
                b_offs = basket_to_offerings.get(basket.id, [])
                if len(b_offs) >= 2:
                    lit_name = f"elective_basket_{basket.id}"
                    a_eb = model.NewBoolVar(lit_name)
                    assumptions.append(a_eb)
                    assumption_metadata[lit_name] = {
                        "type": "ELECTIVE_BASKET",
                        "id": basket.id,
                        "label": f"Elective Basket '{basket.code}' synchronized timeslots",
                        "basketId": basket.id,
                    }

                    base_off = b_offs[0]
                    for other_off in b_offs[1:]:
                        # Synchronize starts for every valid timeslot
                        for day in self.days:
                            for slot in range(self.slots_per_day):
                                base_starts = starts_by_offering_slot.get((base_off.id, day, slot), [])
                                other_starts = starts_by_offering_slot.get((other_off.id, day, slot), [])
                                base_expr = sum(base_starts) if base_starts else 0
                                other_expr = sum(other_starts) if other_starts else 0
                                model.Add(base_expr == other_expr).OnlyEnforceIf(a_eb)

                    # Electives in the basket cannot overlap whole-cohort core lectures OR subgroup sessions for any cohort in the basket
                    basket_cohort_ids = set()
                    for b_off in b_offs:
                        basket_cohort_ids.add(b_off.cohortId)
                    if basket.cohortIds:
                        basket_cohort_ids.update(basket.cohortIds)

                    for day in self.days:
                        for slot in range(self.slots_per_day):
                            # Any start of base_off that covers slot:
                            dur = base_off.sessionDurationSlots
                            basket_active = []
                            for offset in range(dur):
                                p = slot - offset
                                if p >= 0:
                                    basket_active.extend(starts_by_offering_slot.get((base_off.id, day, p), []))

                            if basket_active:
                                for c_id in basket_cohort_ids:
                                    # 1. Whole-cohort core lectures of this cohort cannot overlap elective basket
                                    core_list = units_by_cohort_core_slot.get((c_id, day, slot), [])
                                    if core_list:
                                        model.Add(sum(core_list) + sum(basket_active) <= 1)

                                    # 2. Subgroup practicals of this cohort cannot overlap elective basket
                                    for group in self.payload.studentGroups:
                                        if group.cohortId == c_id:
                                            sub_list = units_by_subgroup_slot.get((group.id, day, slot), [])
                                            if sub_list:
                                                model.Add(sum(sub_list) + sum(basket_active) <= 1)

        # Educator Workload Caps (Weekly & Daily)
        for educator in self.payload.educators:
            weekly_pairs = units_by_educator_weekly.get(educator.id, [])
            if weekly_pairs:
                lit_name = f"educator_weekly_cap_{educator.id}"
                a_ew = model.NewBoolVar(lit_name)
                assumptions.append(a_ew)
                assumption_metadata[lit_name] = {
                    "type": "EDUCATOR_WEEKLY_CAP",
                    "id": educator.id,
                    "label": f"Educator '{educator.name}' weekly workload cap ({educator.maxHoursPerWeek} hrs)",
                    "educatorId": educator.id,
                    "maxHours": educator.maxHoursPerWeek,
                }
                model.Add(sum(dur * var for dur, var in weekly_pairs) <= educator.maxHoursPerWeek).OnlyEnforceIf(a_ew)

            # Daily cap
            for day in self.days:
                day_pairs = units_by_educator_day.get((educator.id, day), [])
                if day_pairs:
                    lit_name = f"educator_daily_cap_{educator.id}_{day}"
                    a_ed = model.NewBoolVar(lit_name)
                    assumptions.append(a_ed)
                    assumption_metadata[lit_name] = {
                        "type": "EDUCATOR_DAILY_CAP",
                        "id": educator.id,
                        "label": f"Educator '{educator.name}' daily cap on Day {day} ({educator.maxHoursPerDay} hrs)",
                        "educatorId": educator.id,
                        "day": day,
                        "maxHours": educator.maxHoursPerDay,
                    }
                    model.Add(sum(dur * var for dur, var in day_pairs) <= educator.maxHoursPerDay).OnlyEnforceIf(a_ed)

        # Objective terms collector for soft rules and optimization terms
        objective_terms = []

        # Dynamic HOD Rules
        hod_rules = self.payload.hodRules or self.payload.dynamicRules or []
        for rule in hod_rules:
            if rule.active is False:
                continue

            lit_name = f"hod_rule_{rule.id}"
            a_rule = model.NewBoolVar(lit_name)
            if rule.isHard:
                assumptions.append(a_rule)
            assumption_metadata[lit_name] = {
                "type": f"HOD_RULE_{rule.ruleType}",
                "id": rule.id,
                "label": f"HOD Rule '{rule.ruleType}' (ID: {rule.id})",
                "ruleId": rule.id,
            }

            penalty = int(rule.weight) if rule.weight else 100

            if rule.ruleType == "TEMPORAL_BLACKOUT":
                target_day = rule.targetDay
                target_slot = getattr(rule, "targetSlot", None)
                blackout_vars = []
                if target_day is not None and target_day in self.days:
                    target_offering = rule.offeringId or rule.courseOfferingId
                    target_educator = rule.educatorId

                    if target_offering and target_offering in self.offering_map:
                        slots_to_check = [target_slot] if (target_slot is not None and 0 <= target_slot < self.slots_per_day) else range(self.slots_per_day)
                        for slot in slots_to_check:
                            blackout_vars.extend(
                                starts_by_offering_slot.get((target_offering, target_day, slot), [])
                            )
                    elif target_educator:
                        for (off_id, k, v_id, d, p), var in x_vars.items():
                            if d == target_day and self.offering_map[off_id].educatorId == target_educator:
                                if target_slot is None or p == target_slot:
                                    blackout_vars.append(var)

                if blackout_vars:
                    if rule.isHard:
                        model.Add(sum(blackout_vars) == 0).OnlyEnforceIf(a_rule)
                    else:
                        objective_terms.append(penalty * sum(blackout_vars))

            elif rule.ruleType == "PREFERRED_TIMESLOT":
                target_day = rule.targetDay
                target_slot = getattr(rule, "targetSlot", None)
                pref_matches = []
                if target_day is not None and target_day in self.days and target_slot is not None:
                    target_offering = rule.offeringId or rule.courseOfferingId
                    target_educator = rule.educatorId
                    if target_offering and target_offering in self.offering_map:
                        pref_matches.extend(
                            starts_by_offering_slot.get((target_offering, target_day, target_slot), [])
                        )
                    elif target_educator:
                        for (off_id, k, v_id, d, p), var in x_vars.items():
                            if d == target_day and p == target_slot and self.offering_map[off_id].educatorId == target_educator:
                                pref_matches.append(var)
                if pref_matches:
                    if rule.isHard:
                        model.Add(sum(pref_matches) >= 1).OnlyEnforceIf(a_rule)
                    else:
                        objective_terms.append(-penalty * sum(pref_matches))

            elif rule.ruleType == "DAILY_DISPERSION":
                max_per_day = rule.quotaCount or rule.targetDuration or 1
                target_offering = rule.offeringId or rule.courseOfferingId
                if target_offering and target_offering in self.offering_map:
                    for day in self.days:
                        day_starts = units_by_offering_day.get((target_offering, day), [])
                        if day_starts:
                            if rule.isHard:
                                model.Add(sum(day_starts) <= max_per_day).OnlyEnforceIf(a_rule)
                            else:
                                excess = model.NewIntVar(0, self.slots_per_day, f"excess_disp_{rule.id}_{day}")
                                model.Add(excess >= sum(day_starts) - max_per_day)
                                objective_terms.append(penalty * excess)

            elif rule.ruleType == "WEEKLY_QUOTA":
                target_offering = rule.offeringId or rule.courseOfferingId
                quota = rule.quotaCount
                if target_offering and target_offering in self.offering_map and quota is not None:
                    off_vars = []
                    for day in self.days:
                        for slot in range(self.slots_per_day):
                            off_vars.extend(
                                starts_by_offering_slot.get((target_offering, day, slot), [])
                            )
                    if off_vars:
                        if rule.isHard:
                            model.Add(sum(off_vars) == quota).OnlyEnforceIf(a_rule)
                        else:
                            dev = model.NewIntVar(0, self.slots_per_day * len(self.days), f"dev_quota_{rule.id}")
                            model.Add(dev >= sum(off_vars) - quota)
                            model.Add(dev >= quota - sum(off_vars))
                            objective_terms.append(penalty * dev)

            elif rule.ruleType == "CONTIGUOUS_BLOCK":
                target_offering = rule.offeringId or rule.courseOfferingId
                if target_offering and target_offering in self.offering_map:
                    off = self.offering_map[target_offering]
                    dur = off.sessionDurationSlots
                    candidates = self._get_candidate_venues(off)

                    # For offerings with multiple sessions per week, enforce consecutive periods on the identical day
                    # in the identical room: X[k, v, (d, p)] == 1 => X[k+1, v, (d, p+dur)] == 1
                    if off.sessionsPerWeek >= 2:
                        for k in range(0, off.sessionsPerWeek - 1, 2):
                            for venue in candidates:
                                for day, slot in self._get_valid_starts(dur):
                                    var_0 = x_vars.get((off.id, k, venue.id, day, slot))
                                    next_slot = slot + dur
                                    var_1 = x_vars.get((off.id, k + 1, venue.id, day, next_slot))

                                    if var_0 is not None:
                                        if var_1 is not None and self._is_valid_start_slot(dur, next_slot):
                                            if rule.isHard:
                                                model.Add(var_0 <= var_1).OnlyEnforceIf(a_rule)
                                            else:
                                                viol = model.NewIntVar(0, 1, f"viol_contig_{rule.id}_{k}_{venue.id[:4]}_{day}_{slot}")
                                                model.Add(viol >= var_0 - var_1)
                                                objective_terms.append(penalty * viol)
                                        else:
                                            # next slot is invalid for duration, so var_0 cannot be scheduled here
                                            if rule.isHard:
                                                model.Add(var_0 == 0).OnlyEnforceIf(a_rule)
                                            else:
                                                objective_terms.append(penalty * var_0)

        # Soft Optimization Objectives
        soft_weights = self.payload.softWeights
        w_load = int(soft_weights.balanceDailyLoad or 0) if soft_weights else 0
        w_pref = int(soft_weights.honorPreferences or 0) if soft_weights else 0
        w_gaps = int(soft_weights.minimizeEducatorGaps or 0) if soft_weights else 0

        # 1. Honor Educator Preferred Slots (Reward preference matches)
        if w_pref > 0 and educator_prefs:
            pref_vars = []
            for (off_id, k, v_id, d, p), var in x_vars.items():
                off = self.offering_map[off_id]
                dur = off.sessionDurationSlots
                for offset in range(dur):
                    if (off.educatorId, d, p + offset) in educator_prefs:
                        pref_vars.append(var)
                        break
            if pref_vars:
                pref_score = model.NewIntVar(0, len(pref_vars) * 10, "pref_score")
                model.Add(pref_score == sum(pref_vars))
                objective_terms.append(-w_pref * pref_score)

        # 2. Balance Daily Cohort Load (Minimize peak daily hours)
        if w_load > 0:
            for cohort in self.payload.cohorts:
                daily_loads = []
                for day in self.days:
                    day_terms = []
                    for offering in self.payload.offerings:
                        if offering.cohortId == cohort.id:
                            dur = offering.sessionDurationSlots
                            day_terms.extend(
                                dur * var for var in units_by_offering_day.get((offering.id, day), [])
                            )
                    if day_terms:
                        load_var = model.NewIntVar(0, self.slots_per_day, f"load_{cohort.id[:6]}_{day}")
                        model.Add(load_var == sum(day_terms))
                        daily_loads.append(load_var)

                if daily_loads:
                    max_cohort_load = model.NewIntVar(0, self.slots_per_day, f"max_load_{cohort.id[:6]}")
                    for d_load in daily_loads:
                        model.Add(max_cohort_load >= d_load)
                    objective_terms.append(w_load * max_cohort_load)

        # 3. Minimize Educator Idle Gaps (Pull teaching periods together)
        if w_gaps > 0:
            for educator in self.payload.educators:
                for day in self.days:
                    day_period_vars = []
                    for slot in range(self.slots_per_day):
                        period_vars = units_by_educator_slot.get((educator.id, day, slot), [])
                        if period_vars:
                            day_period_vars.append((slot, period_vars))

                    if len(day_period_vars) >= 2:
                        all_x_for_day = [v for _, p_vars in day_period_vars for v in p_vars]
                        teaches_day = model.NewBoolVar(f"teaches_{educator.id[:6]}_{day}")
                        model.Add(sum(all_x_for_day) >= 1).OnlyEnforceIf(teaches_day)
                        model.Add(sum(all_x_for_day) == 0).OnlyEnforceIf(teaches_day.Not())

                        first_slot = model.NewIntVar(0, self.slots_per_day - 1, f"first_{educator.id[:6]}_{day}")
                        last_slot = model.NewIntVar(0, self.slots_per_day - 1, f"last_{educator.id[:6]}_{day}")

                        for slot, p_vars in day_period_vars:
                            for var in p_vars:
                                model.Add(first_slot <= slot).OnlyEnforceIf(var)
                                model.Add(last_slot >= slot).OnlyEnforceIf(var)

                        span = model.NewIntVar(0, self.slots_per_day, f"span_{educator.id[:6]}_{day}")
                        model.Add(span >= last_slot - first_slot + 1).OnlyEnforceIf(teaches_day)
                        model.Add(span == 0).OnlyEnforceIf(teaches_day.Not())

                        gap = model.NewIntVar(0, self.slots_per_day, f"gap_{educator.id[:6]}_{day}")
                        model.Add(gap >= span - sum(all_x_for_day))
                        objective_terms.append(w_gaps * gap)

        # 4. Reserve Spare / Overflow / Backup Venues (prefer primary venues unless overflow/maintenance)
        if spare_venue_vars:
            objective_terms.append(500 * sum(spare_venue_vars))

        if objective_terms:
            model.Minimize(sum(objective_terms))

        # Register assumptions with model
        if assumptions:
            model.AddAssumptions(assumptions)

        # Solver Invocation
        solver = cp_model.CpSolver()
        time_limit = 30
        if self.payload.solveOptions and self.payload.solveOptions.timeLimitSeconds:
            time_limit = self.payload.solveOptions.timeLimitSeconds
        elif self.payload.timeLimitSeconds:
            time_limit = self.payload.timeLimitSeconds

        solver.parameters.max_time_in_seconds = float(time_limit)
        solver.parameters.num_search_workers = int(
            (self.payload.solveOptions.searchWorkers if self.payload.solveOptions else 4) or 4
        )
        solver.parameters.random_seed = int(
            (self.payload.solveOptions.randomSeed if self.payload.solveOptions else 42) or 42
        )

        status = solver.Solve(model)
        solve_time_ms = round((time.perf_counter() - start_time) * 1000, 2)

        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            result_sessions: List[SolveResultSession] = []
            for (off_id, k, v_id, d, p), var in x_vars.items():
                if solver.Value(var) == 1:
                    off = self.offering_map[off_id]
                    dur = off.sessionDurationSlots
                    course_id = off.courseId or off.courseCode or off_id
                    session_type = "PRACTICAL" if (dur > 1 or off.studentGroupId) else "LECTURE"

                    result_sessions.append(
                        SolveResultSession(
                            courseOfferingId=off_id,
                            courseId=course_id,
                            educatorId=off.educatorId,
                            venueId=v_id,
                            cohortId=off.cohortId,
                            studentGroupId=off.studentGroupId,
                            dayOfWeek=d,
                            day=d,
                            startSlotIndex=p,
                            slot=p,
                            durationSlots=dur,
                            duration=dur,
                            sessionType=session_type,
                        )
                    )

            # Sort sessions chronologically for deterministic output
            result_sessions.sort(key=lambda s: (s.dayOfWeek, s.startSlotIndex, s.cohortId))

            status_str = "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE"
            obj_val = round(solver.ObjectiveValue(), 2) if objective_terms else 0.0

            return SolveResult(
                status=status_str,
                solveTimeMs=solve_time_ms,
                objectiveValue=obj_val,
                gapPercent=0.0,
                sessions=result_sessions,
                metrics=SolverMetrics(
                    status=status_str,
                    solveTimeMs=solve_time_ms,
                    objectiveValue=obj_val,
                    gapPercent=0.0,
                ),
            )

        elif status == cp_model.INFEASIBLE:
            # If model had an objective, clear objective and solve pure feasibility to extract minimal assumption core
            if objective_terms:
                model.Proto().clear_objective()
                solver.parameters.num_search_workers = 1
                solver.Solve(model)
            core = solver.SufficientAssumptionsForInfeasibility()
            conflicting_rule_ids = []
            core_explanations = []

            for lit in core:
                var_idx = lit if lit >= 0 else -lit - 1
                try:
                    var_name = model.GetBoolVarFromProtoIndex(var_idx).Name()
                except Exception:
                    var_name = str(lit)

                meta = assumption_metadata.get(var_name, {})
                rule_id = meta.get("id") or var_name
                conflicting_rule_ids.append(rule_id)
                label = meta.get("label") or var_name
                core_explanations.append(label)

            # Deduplicate preserving insertion order
            conflicting_rule_ids = list(dict.fromkeys(conflicting_rule_ids))
            core_explanations = list(dict.fromkeys(core_explanations))

            # If core was empty or incomplete, synthesize root-cause explanation
            if not conflicting_rule_ids:
                explanation = self._synthesize_fallback_infeasibility()
                conflicting_rule_ids = ["infeasible-schedule-constraints"]
            else:
                formatted_causes = "; ".join(core_explanations)
                explanation = f"Conflict detected among the following constraints: {formatted_causes}."

            return SolveResult(
                status="INFEASIBLE",
                solveTimeMs=solve_time_ms,
                objectiveValue=0.0,
                gapPercent=0.0,
                sessions=[],
                metrics=SolverMetrics(
                    status="INFEASIBLE",
                    solveTimeMs=solve_time_ms,
                    objectiveValue=0.0,
                    gapPercent=0.0,
                ),
                musExplanation=explanation,
                conflictingRuleIds=conflicting_rule_ids,
                musCoreRuleIds=conflicting_rule_ids,
            )

        else:
            return SolveResult(
                status="TIMEOUT",
                solveTimeMs=solve_time_ms,
                objectiveValue=0.0,
                gapPercent=0.0,
                sessions=[],
                metrics=SolverMetrics(
                    status="TIMEOUT",
                    solveTimeMs=solve_time_ms,
                    objectiveValue=0.0,
                    gapPercent=0.0,
                ),
                musExplanation="Solver execution timed out before reaching a feasible solution.",
            )

    def _synthesize_fallback_infeasibility(self) -> str:
        """Heuristic analysis to pinpoint conflicting resource limits when core assumptions are empty."""
        for educator in self.payload.educators:
            total_hours = sum(
                o.sessionsPerWeek * o.sessionDurationSlots
                for o in self.payload.offerings
                if o.educatorId == educator.id
            )
            if total_hours > educator.maxHoursPerWeek:
                return (
                    f"Conflict: Educator '{educator.name}' is assigned {total_hours} weekly hours across offerings, "
                    f"which exceeds their maxHoursPerWeek cap of {educator.maxHoursPerWeek} hours."
                )

        usable_weekly_slots = len(self.days) * self.slots_per_day
        for cohort in self.payload.cohorts:
            cohort_hours = sum(
                o.sessionsPerWeek * o.sessionDurationSlots
                for o in self.payload.offerings
                if o.cohortId == cohort.id and not o.studentGroupId
            )
            if cohort_hours > usable_weekly_slots:
                return (
                    f"Conflict: Cohort '{cohort.code}' requires {cohort_hours} weekly lecture hours, "
                    f"exceeding the institutional capacity of {usable_weekly_slots} usable weekly slots."
                )

        return "Infeasible schedule: constraints on venues, educator availability, or cohort hours cannot be reconciled."
