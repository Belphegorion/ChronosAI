"""
Asquare (A²) - Parameterized Google OR-Tools CP-SAT Timetable Engine
High-density symmetry-broken formulation using start-time variables,
native clique propagation (AddExactlyOne / AddAtMostOne), indicator-based
soft objectives, incremental warm-starting, cooperative cancellation, and
on-demand assumption-based MUS infeasibility diagnostics.
"""

from __future__ import annotations

import logging
import math
import threading
import time
from typing import Any, Dict, List, Optional, Set, Tuple

try:
    import psutil  # type: ignore
except ImportError:
    psutil = None  # type: ignore

try:
    from ortools.sat.python import cp_model  # type: ignore
    ORTOOLS_AVAILABLE = True
except ImportError:
    cp_model = None  # type: ignore
    ORTOOLS_AVAILABLE = False

from models import (
    Cohort,
    CourseOffering,
    Educator,
    ElectiveBasket,
    HODRule,
    HintSession,
    SolveRequestPayload,
    SolveResult,
    SolveResultSession,
    SolverMetrics,
    StudentGroup,
    Venue,
)

logger = logging.getLogger("asquare.solver")


if ORTOOLS_AVAILABLE:
    class _SolveMonitorCallback(cp_model.CpSolverSolutionCallback):
        """Captures time-to-first-feasible and checks cooperative cancellation."""

        def __init__(self, cancel_event: Optional[threading.Event], solve_start_ts: float):
            super().__init__()
            self._cancel_event = cancel_event
            self._solve_start_ts = solve_start_ts
            self.first_solution_ms: Optional[float] = None
            self.solutions_found: int = 0

        def on_solution_callback(self) -> None:
            self.solutions_found += 1
            if self.first_solution_ms is None:
                self.first_solution_ms = round((time.perf_counter() - self._solve_start_ts) * 1000.0, 2)
            if self._cancel_event is not None and self._cancel_event.is_set():
                self.StopSearch()


def _get_rss_mb() -> Optional[float]:
    if psutil is None:
        return None
    try:
        return round(psutil.Process().memory_info().rss / (1024.0 * 1024.0), 2)
    except Exception:
        return None


class SolverEngine:
    def __init__(
        self,
        payload: SolveRequestPayload,
        cancel_event: Optional[threading.Event] = None,
    ):
        self.payload = payload
        self.cancel_event = cancel_event
        self.days: List[int] = sorted(list(dict.fromkeys(payload.timeConfig.days)))
        self.slots_per_day: int = payload.timeConfig.slotsPerDay
        self.break_after_slots: Set[int] = {
            b.afterSlot for b in (payload.timeConfig.breaks or [])
        }

        self.cohort_map: Dict[str, Cohort] = {c.id: c for c in payload.cohorts}
        self.student_group_map: Dict[str, StudentGroup] = {
            g.id: g for g in (payload.studentGroups or [])
        }
        self.educator_map: Dict[str, Educator] = {e.id: e for e in payload.educators}
        self.venue_map: Dict[str, Venue] = {v.id: v for v in payload.venues}
        self.course_map: Dict[str, Any] = {c.id: c for c in (payload.courses or [])}
        self.offering_map: Dict[str, CourseOffering] = {
            o.id: o for o in payload.offerings
        }
        self.basket_map: Dict[str, ElectiveBasket] = {
            b.id: b for b in (payload.electiveBaskets or [])
        }

        self.educator_unavail: Dict[str, Set[Tuple[int, int]]] = {
            e.id: {(u.day, u.slot) for u in (e.unavailableSlots or [])}
            for e in payload.educators
        }
        self.educator_pref: Dict[str, Set[Tuple[int, int]]] = {
            e.id: {(u.day, u.slot) for u in (e.preferredSlots or [])}
            for e in payload.educators
        }
        self.venue_unavail: Dict[str, Set[Tuple[int, int]]] = {
            v.id: {(u.day, u.slot) for u in (v.unavailableSlots or [])}
            for v in payload.venues
        }

        # Map offering -> set of elective basket IDs
        self.offering_baskets: Dict[str, Set[str]] = {o.id: set() for o in payload.offerings}
        for o in payload.offerings:
            if o.electiveBasketId:
                self.offering_baskets[o.id].add(o.electiveBasketId)
        for b in (payload.electiveBaskets or []):
            explicit_match = False
            for oid in (b.offeringIds or []):
                if oid in self.offering_baskets:
                    self.offering_baskets[oid].add(b.id)
                    explicit_match = True
            if any(o.electiveBasketId == b.id for o in payload.offerings):
                explicit_match = True
            if not explicit_match and b.courseIds:
                b_courses = set(b.courseIds)
                b_cohorts = set(b.cohortIds or [])
                for o in payload.offerings:
                    if o.courseId and o.courseId in b_courses:
                        if not b_cohorts or o.cohortId in b_cohorts:
                            self.offering_baskets[o.id].add(b.id)

        self.active_rules: List[HODRule] = [
            r for r in (payload.hodRules or payload.dynamicRules or [])
            if r.active is not False
        ]

        # Precompute candidate venues per offering
        self._candidate_venues_cache: Dict[str, List[Venue]] = {}
        for o in payload.offerings:
            self._candidate_venues_cache[o.id] = self._compute_candidate_venues(o)

        # Precompute valid start slots per duration
        self._valid_starts_cache: Dict[int, List[Tuple[int, int]]] = {}

    def _is_valid_start_slot(self, duration: int, slot: int) -> bool:
        if slot < 0 or slot + duration > self.slots_per_day:
            return False
        for b_after in self.break_after_slots:
            if slot < b_after < slot + duration:
                return False
        return True

    def _get_valid_starts(self, duration: int) -> List[Tuple[int, int]]:
        if duration not in self._valid_starts_cache:
            starts: List[Tuple[int, int]] = []
            for d in self.days:
                for p in range(self.slots_per_day):
                    if self._is_valid_start_slot(duration, p):
                        starts.append((d, p))
            self._valid_starts_cache[duration] = starts
        return self._valid_starts_cache[duration]

    def _compute_headcount(self, offering: CourseOffering) -> int:
        if offering.studentGroupId and offering.studentGroupId in self.student_group_map:
            return self.student_group_map[offering.studentGroupId].headcount
        if offering.cohortId in self.cohort_map:
            return self.cohort_map[offering.cohortId].headcount
        return 1

    def _compute_candidate_venues(
        self, offering: CourseOffering, include_spare: bool = True
    ) -> List[Venue]:
        if offering.pinnedVenueId:
            pinned = self.venue_map.get(offering.pinnedVenueId)
            return [pinned] if pinned else []

        headcount = self._compute_headcount(offering)
        req_type = offering.requiredVenueTypeId
        candidates = [
            v for v in self.payload.venues
            if v.venueTypeId == req_type
            and v.capacity >= headcount
            and (include_spare or not v.isSpare)
        ]
        # Prefer base venue first, then non-spare tightest-fit venues
        base_venue_id = None
        if offering.cohortId in self.cohort_map:
            base_venue_id = self.cohort_map[offering.cohortId].baseVenueId
        candidates.sort(
            key=lambda v: (
                0 if v.id == base_venue_id else 1,
                1 if v.isSpare else 0,
                v.capacity,
                v.id,
            )
        )
        return candidates

    def _get_candidate_venues(self, offering: CourseOffering) -> List[Venue]:
        return self._candidate_venues_cache.get(offering.id, [])

    def _is_educator_available(self, edu_id: str, d: int, s: int, dur: int) -> bool:
        unavail = self.educator_unavail.get(edu_id)
        if not unavail:
            return True
        for p in range(s, s + dur):
            if (d, p) in unavail:
                return False
        return True

    def _is_venue_available(self, venue_id: str, d: int, s: int, dur: int) -> bool:
        unavail = self.venue_unavail.get(venue_id)
        if not unavail:
            return True
        for p in range(s, s + dur):
            if (d, p) in unavail:
                return False
        return True

    def _get_effective_weekly_quota(self, offering: CourseOffering) -> int:
        """Wait: return offering.sessionsPerWeek; conflicting hard WEEKLY_QUOTA rules are enforced separately."""
        return offering.sessionsPerWeek

    def solve(self) -> SolveResult:
        if not ORTOOLS_AVAILABLE:
            return SolveResult(
                status="MODEL_INVALID",
                solveTimeMs=0.0,
                musExplanation="Google OR-Tools backend is unavailable in this environment.",
            )
        if self.cancel_event is not None and self.cancel_event.is_set():
            return SolveResult(
                status="CANCELLED",
                solveTimeMs=0.0,
                musExplanation="Solve request cancelled prior to execution.",
            )
        return self._solve_internal()

    def _configure_solver(self, solver: "cp_model.CpSolver", time_limit: float, workers: int) -> None:
        opts = self.payload.solveOptions
        solver.parameters.max_time_in_seconds = float(max(0.1, time_limit))
        solver.parameters.num_search_workers = int(workers)
        seed = 42 if (opts is None or opts.randomSeed is None) else int(opts.randomSeed)
        solver.parameters.random_seed = seed
        if opts and opts.relativeGapLimit is not None and opts.relativeGapLimit > 0.0:
            solver.parameters.relative_gap_limit = float(opts.relativeGapLimit)
        if opts and opts.logSearchProgress:
            solver.parameters.log_search_progress = True
        if opts and opts.maxMemoryMb and hasattr(solver.parameters, "max_memory_in_mb"):
            solver.parameters.max_memory_in_mb = int(opts.maxMemoryMb)

    def _build_hard_blackout_set(self) -> Dict[str, Set[Tuple[int, int]]]:
        """Collects (day, slot) blocked by active hard TEMPORAL_BLACKOUT rules."""
        blocked_by_offering: Dict[str, Set[Tuple[int, int]]] = {
            o.id: set() for o in self.payload.offerings
        }
        for rule in self.active_rules:
            if not rule.isHard or rule.ruleType != "TEMPORAL_BLACKOUT":
                continue
            target_off = rule.offeringId or rule.courseOfferingId
            target_edu = rule.educatorId
            days_to_block = (
                [rule.targetDay] if rule.targetDay is not None else self.days
            )
            slots_to_block = (
                [rule.targetSlot] if rule.targetSlot is not None else list(range(self.slots_per_day))
            )
            for o in self.payload.offerings:
                matches_off = bool(target_off and o.id == target_off)
                matches_edu = bool(target_edu and not target_off and o.educatorId == target_edu)
                if matches_off or matches_edu:
                    for d in days_to_block:
                        for p in slots_to_block:
                            blocked_by_offering[o.id].add((d, p))
        return blocked_by_offering

    def _build_and_solve_primary(
        self,
        time_limit: float,
        workers: int,
        include_spare: bool = False,
    ) -> Tuple[int, "cp_model.CpSolver", "cp_model.CpModel", Dict[Any, Any], Dict[Any, Any], float, Optional[float], List[str]]:
        """
        Builds the clean un-reified CP-SAT formulation and runs primary optimization.
        Returns (status, solver, model, y_vars, x_vars, build_ms, first_solution_ms, structural_issues).
        """
        build_start = time.perf_counter()
        model = cp_model.CpModel()

        # Precompute hard temporal blackouts per offering for tight variable pruning
        hard_blackouts = self._build_hard_blackout_set()

        # Precompute hard FIXED sessions map for incremental mode (if provided)
        fixed_map: Dict[Tuple[str, int, int], Optional[str]] = {}
        for fs in (self.payload.fixedSessions or []):
            d = fs.dayOfWeek if fs.dayOfWeek is not None else fs.day
            p = fs.startSlotIndex if fs.startSlotIndex is not None else fs.slot
            if d is not None and p is not None:
                fixed_map[(fs.courseOfferingId, int(d), int(p))] = fs.venueId

        # y_vars[(off_id, d, s)] = BoolVar indicating session starts at (d, s)
        # x_vars[(off_id, v_id, d, s)] = BoolVar indicating session starts at (d, s) in venue v_id
        y_vars: Dict[Tuple[str, int, int], Any] = {}
        x_vars: Dict[Tuple[str, str, int, int], Any] = {}
        y_by_offering: Dict[str, List[Tuple[int, int, Any]]] = {}

        structural_issues: List[str] = []

        for o in self.payload.offerings:
            if self.cancel_event is not None and self.cancel_event.is_set():
                return (
                    cp_model.UNKNOWN,
                    cp_model.CpSolver(),
                    model,
                    y_vars,
                    x_vars,
                    (time.perf_counter() - build_start) * 1000.0,
                    None,
                    structural_issues,
                )
            cand_venues = self._compute_candidate_venues(o, include_spare=include_spare)
            if not cand_venues:
                structural_issues.append(
                    f"Offering '{o.courseCode or o.id}' ({o.id}) has zero venues matching type '{o.requiredVenueTypeId}' and headcount {self._compute_headcount(o)}."
                )
                y_by_offering[o.id] = []
                continue

            dur = o.sessionDurationSlots
            starts = self._get_valid_starts(dur)
            off_blackout = hard_blackouts.get(o.id, set())
            o_y_list: List[Tuple[int, int, Any]] = []

            for d, s in starts:
                if not self._is_educator_available(o.educatorId, d, s, dur):
                    continue
                if off_blackout and any((d, p) in off_blackout for p in range(s, s + dur)):
                    continue

                avail_venues = [
                    v for v in cand_venues if self._is_venue_available(v.id, d, s, dur)
                ]
                if not avail_venues:
                    continue

                if len(avail_venues) == 1:
                    v0 = avail_venues[0]
                    var = model.NewBoolVar(f"x_{o.id}_{v0.id}_{d}_{s}")
                    x_vars[(o.id, v0.id, d, s)] = var
                    y_vars[(o.id, d, s)] = var
                    o_y_list.append((d, s, var))
                else:
                    y_var = model.NewBoolVar(f"y_{o.id}_{d}_{s}")
                    y_vars[(o.id, d, s)] = y_var
                    o_y_list.append((d, s, y_var))
                    v_vars = []
                    for v in avail_venues:
                        x_var = model.NewBoolVar(f"x_{o.id}_{v.id}_{d}_{s}")
                        x_vars[(o.id, v.id, d, s)] = x_var
                        v_vars.append(x_var)
                    # Native SAT clause: if y==1 pick exactly one venue; if y==0 all x==0
                    model.AddExactlyOne(v_vars + [y_var.Not()])

            y_by_offering[o.id] = o_y_list
            if len(o_y_list) < o.sessionsPerWeek:
                structural_issues.append(
                    f"Offering '{o.courseCode or o.id}' ({o.id}) requires {o.sessionsPerWeek} sessions/week but only {len(o_y_list)} valid timeslots exist after constraints."
                )

        if structural_issues:
            build_ms = (time.perf_counter() - build_start) * 1000.0
            dummy_solver = cp_model.CpSolver()
            return cp_model.INFEASIBLE, dummy_solver, model, y_vars, x_vars, build_ms, None, structural_issues

        # 1. Offering weekly session count
        for o in self.payload.offerings:
            vars_only = [var for _, _, var in y_by_offering[o.id]]
            if o.sessionsPerWeek == 1:
                model.AddExactlyOne(vars_only)
            else:
                model.Add(sum(vars_only) == o.sessionsPerWeek)

        # Apply hard fixedSessions (incremental mode)
        for (off_id, fd, fs), f_vid in fixed_map.items():
            if f_vid and (off_id, f_vid, fd, fs) in x_vars:
                model.Add(x_vars[(off_id, f_vid, fd, fs)] == 1)
            elif (off_id, fd, fs) in y_vars:
                model.Add(y_vars[(off_id, fd, fs)] == 1)

        # Index y_vars covering each (offering_id, d, p) slot
        # For slot coverage map by entity:
        edu_slot_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        venue_slot_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        cohort_core_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        subgroup_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        basket_cohort_cover: Dict[Tuple[str, str, int, int], List[Any]] = {}

        for o in self.payload.offerings:
            dur = o.sessionDurationSlots
            baskets = self.offering_baskets.get(o.id, set())
            is_elective = bool(baskets)

            for d, s, y_var in y_by_offering[o.id]:
                for p in range(s, s + dur):
                    edu_slot_cover.setdefault((o.educatorId, d, p), []).append(y_var)
                    if o.studentGroupId:
                        subgroup_cover.setdefault((o.studentGroupId, d, p), []).append(y_var)
                    elif not is_elective:
                        cohort_core_cover.setdefault((o.cohortId, d, p), []).append(y_var)
                    else:
                        for b_id in baskets:
                            b_obj = self.basket_map.get(b_id)
                            c_ids = (b_obj.cohortIds if b_obj and b_obj.cohortIds else [o.cohortId])
                            for cid in c_ids:
                                basket_cohort_cover.setdefault((cid, b_id, d, p), []).append(y_var)

        for (off_id, v_id, d, s), x_var in x_vars.items():
            dur = self.offering_map[off_id].sessionDurationSlots
            for p in range(s, s + dur):
                venue_slot_cover.setdefault((v_id, d, p), []).append(x_var)

        # 2. Venue No-Overlap
        for cover in venue_slot_cover.values():
            if len(cover) >= 2:
                model.AddAtMostOne(cover)

        # 3. Educator No-Overlap + teaches_at_slot indicators + maxHoursPerDay / maxHoursPerWeek
        teaches_at_slot: Dict[Tuple[str, int, int], Any] = {}
        edu_day_vars: Dict[Tuple[str, int], List[Any]] = {}
        edu_week_vars: Dict[str, List[Any]] = {}

        for (e_id, d, p), cover in edu_slot_cover.items():
            if len(cover) == 1:
                t_var = cover[0]
            else:
                t_var = model.NewBoolVar(f"teach_{e_id}_{d}_{p}")
                # Simultaneously prevents educator overlap AND sets t_var == sum(cover)
                model.AddExactlyOne(cover + [t_var.Not()])
            teaches_at_slot[(e_id, d, p)] = t_var
            edu_day_vars.setdefault((e_id, d), []).append(t_var)
            edu_week_vars.setdefault(e_id, []).append(t_var)

        for e in self.payload.educators:
            for d in self.days:
                d_vars = edu_day_vars.get((e.id, d), [])
                if len(d_vars) > e.maxHoursPerDay:
                    model.Add(sum(d_vars) <= e.maxHoursPerDay)
            w_vars = edu_week_vars.get(e.id, [])
            if len(w_vars) > e.maxHoursPerWeek:
                model.Add(sum(w_vars) <= e.maxHoursPerWeek)

        # 4. Cohort Core, Subgroup, Subgroup-vs-Core, and Elective Basket No-Overlap
        cohort_core_busy: Dict[Tuple[str, int, int], Any] = {}
        for (c_id, d, p), cover in cohort_core_cover.items():
            if len(cover) == 1:
                cohort_core_busy[(c_id, d, p)] = cover[0]
            else:
                c_busy = model.NewBoolVar(f"core_{c_id}_{d}_{p}")
                model.AddExactlyOne(cover + [c_busy.Not()])
                cohort_core_busy[(c_id, d, p)] = c_busy

        # Elective baskets for the same cohort cannot overlap cohort core, subgroups, or other baskets
        baskets_per_cohort_slot: Dict[Tuple[str, int, int], List[Any]] = {}
        for (c_id, b_id, d, p), b_cover in basket_cohort_cover.items():
            if len(b_cover) == 1:
                b_active = b_cover[0]
            else:
                b_active = model.NewBoolVar(f"bask_{c_id}_{b_id}_{d}_{p}")
                for bv in b_cover:
                    model.AddImplication(bv, b_active)
            baskets_per_cohort_slot.setdefault((c_id, d, p), []).append(b_active)

        for (c_id, d, p), b_actives in baskets_per_cohort_slot.items():
            clique = list(b_actives)
            c_busy = cohort_core_busy.get((c_id, d, p))
            if c_busy is not None:
                clique.append(c_busy)
            if len(clique) >= 2:
                model.AddAtMostOne(clique)

        for (g_id, d, p), sub_cover in subgroup_cover.items():
            grp = self.student_group_map.get(g_id)
            clique = list(sub_cover)
            if grp is not None:
                c_busy = cohort_core_busy.get((grp.cohortId, d, p))
                if c_busy is not None:
                    clique.append(c_busy)
                b_actives = baskets_per_cohort_slot.get((grp.cohortId, d, p))
                if b_actives:
                    clique.extend(b_actives)
            if len(clique) >= 2:
                model.AddAtMostOne(clique)

        # Synchronize parallel elective offerings inside each ElectiveBasket
        self._apply_elective_basket_sync(model, y_vars)

        # 5. HOD Rules (Hard + Soft)
        soft_terms: List[Any] = []
        self._apply_hod_rules(
            model=model,
            y_vars=y_vars,
            x_vars=x_vars,
            y_by_offering=y_by_offering,
            edu_slot_cover=edu_slot_cover,
            soft_terms=soft_terms,
            use_assumptions=False,
        )

        # 6. Soft Objectives (non-negative minimization)
        soft_weights = self.payload.softWeights
        w_gaps = int(round(soft_weights.minimizeEducatorGaps)) if soft_weights else 80
        w_balance = int(round(soft_weights.balanceDailyLoad)) if soft_weights else 60
        w_pref = int(round(soft_weights.honorPreferences)) if soft_weights else 40

        if w_gaps > 0:
            for e in self.payload.educators:
                for d in self.days:
                    day_slot_pairs = sorted(
                        [(p, teaches_at_slot[(e.id, d, p)])
                         for p in range(self.slots_per_day)
                         if (e.id, d, p) in teaches_at_slot],
                        key=lambda item: item[0],
                    )
                    if len(day_slot_pairs) < 3:
                        continue
                    t_list = [t for _, t in day_slot_pairs]
                    any_t = model.NewBoolVar(f"anyt_{e.id}_{d}")
                    model.Add(sum(t_list) <= len(t_list) * any_t)
                    model.Add(sum(t_list) >= any_t)

                    min_p = day_slot_pairs[0][0]
                    max_p = day_slot_pairs[-1][0]
                    first_p = model.NewIntVar(min_p, max_p, f"firstp_{e.id}_{d}")
                    last_p = model.NewIntVar(min_p, max_p, f"lastp_{e.id}_{d}")
                    for p, t_var in day_slot_pairs:
                        model.Add(first_p <= p).OnlyEnforceIf(t_var)
                        model.Add(last_p >= p).OnlyEnforceIf(t_var)
                    gap_d = model.NewIntVar(0, self.slots_per_day, f"gap_{e.id}_{d}")
                    model.Add(gap_d >= last_p - first_p + 1 - sum(t_list)).OnlyEnforceIf(any_t)
                    soft_terms.append(w_gaps * gap_d)

        if w_balance > 0 and len(self.days) >= 2:
            edu_fixed_hours: Dict[str, int] = {}
            for o in self.payload.offerings:
                edu_fixed_hours[o.educatorId] = edu_fixed_hours.get(o.educatorId, 0) + (
                    o.sessionsPerWeek * o.sessionDurationSlots
                )
            for e in self.payload.educators:
                day_sums = []
                for d in self.days:
                    d_vars = edu_day_vars.get((e.id, d), [])
                    if d_vars:
                        day_sums.append(sum(d_vars))
                    else:
                        day_sums.append(0)
                if sum(1 for ds in day_sums if not isinstance(ds, int)) >= 2:
                    total_h = edu_fixed_hours.get(e.id, 0)
                    num_d = len(self.days)
                    lb_max = min(self.slots_per_day, math.ceil(total_h / num_d))
                    ub_min = min(self.slots_per_day, total_h // num_d)
                    max_load = model.NewIntVar(lb_max, self.slots_per_day, f"maxl_{e.id}")
                    min_load = model.NewIntVar(0, ub_min, f"minl_{e.id}")
                    for ds in day_sums:
                        model.Add(max_load >= ds)
                        model.Add(min_load <= ds)
                    soft_terms.append(w_balance * (max_load - min_load))

        if w_pref > 0:
            for e in self.payload.educators:
                prefs = self.educator_pref.get(e.id)
                if not prefs:
                    continue
                for d, p in prefs:
                    t_var = teaches_at_slot.get((e.id, d, p))
                    if t_var is not None:
                        soft_terms.append(w_pref * (1 - t_var))

        # Spare venue avoidance & home-room affinity
        for (off_id, v_id, d, s), x_var in x_vars.items():
            o = self.offering_map[off_id]
            if o.pinnedVenueId:
                continue
            v = self.venue_map.get(v_id)
            if v is not None and v.isSpare:
                soft_terms.append(50 * x_var)
            else:
                cohort = self.cohort_map.get(o.cohortId)
                if cohort and cohort.baseVenueId and v_id != cohort.baseVenueId:
                    soft_terms.append(2 * x_var)

        # 7. Warm-start hints and optional stability objective in incremental mode
        opts = self.payload.solveOptions
        warm_list = self.payload.warmStartSessions or []
        is_incremental = bool(opts and opts.incrementalMode)
        w_stability = int(round(opts.stabilityWeight if opts and opts.stabilityWeight is not None else 20.0))

        for hs in warm_list:
            hd = hs.dayOfWeek if hs.dayOfWeek is not None else hs.day
            hp = hs.startSlotIndex if hs.startSlotIndex is not None else hs.slot
            if hd is None or hp is None:
                continue
            target_var = None
            if hs.venueId and (hs.courseOfferingId, hs.venueId, int(hd), int(hp)) in x_vars:
                target_var = x_vars[(hs.courseOfferingId, hs.venueId, int(hd), int(hp))]
            elif (hs.courseOfferingId, int(hd), int(hp)) in y_vars:
                target_var = y_vars[(hs.courseOfferingId, int(hd), int(hp))]
            if target_var is not None:
                model.AddHint(target_var, 1)
                if is_incremental and w_stability > 0:
                    soft_terms.append(w_stability * (1 - target_var))

        if soft_terms:
            model.Minimize(sum(soft_terms))

        build_ms = (time.perf_counter() - build_start) * 1000.0

        solver = cp_model.CpSolver()
        self._configure_solver(solver, time_limit=time_limit, workers=workers)
        cb = _SolveMonitorCallback(self.cancel_event, time.perf_counter())

        if self.cancel_event is not None and self.cancel_event.is_set():
            return cp_model.UNKNOWN, solver, model, y_vars, x_vars, build_ms, None, structural_issues

        stop_watchdog = threading.Event()
        watchdog_thread: Optional[threading.Thread] = None
        if self.cancel_event is not None:
            def _watch_cancel() -> None:
                while not stop_watchdog.is_set():
                    if self.cancel_event is not None and self.cancel_event.is_set():
                        try:
                            solver.stop_search()
                        except Exception:
                            pass
                    stop_watchdog.wait(timeout=0.05)

            watchdog_thread = threading.Thread(
                target=_watch_cancel,
                name="asquare-cancel-watchdog",
                daemon=True,
            )
            watchdog_thread.start()

        try:
            status = solver.solve(model, cb)
        finally:
            stop_watchdog.set()
            if watchdog_thread is not None:
                watchdog_thread.join(timeout=0.5)

        return status, solver, model, y_vars, x_vars, build_ms, cb.first_solution_ms, structural_issues

    def _apply_elective_basket_sync(
        self,
        model: "cp_model.CpModel",
        y_vars: Dict[Tuple[str, int, int], Any],
    ) -> None:
        """Synchronizes parallel elective offerings within each ElectiveBasket onto identical timeslots."""
        by_basket: Dict[str, List[CourseOffering]] = {}
        for o in self.payload.offerings:
            for b_id in self.offering_baskets.get(o.id, set()):
                by_basket.setdefault(b_id, []).append(o)

        for b_id, b_offs in by_basket.items():
            if len(b_offs) < 2:
                continue
            b_offs_sorted = sorted(
                b_offs, key=lambda o: (-o.sessionsPerWeek, -o.sessionDurationSlots, o.id)
            )
            o_ref = b_offs_sorted[0]
            all_coords = self._get_valid_starts(o_ref.sessionDurationSlots)
            for o_other in b_offs_sorted[1:]:
                same_shape = (
                    o_other.sessionsPerWeek == o_ref.sessionsPerWeek
                    and o_other.sessionDurationSlots == o_ref.sessionDurationSlots
                )
                coords = set(all_coords) | set(self._get_valid_starts(o_other.sessionDurationSlots))
                for d, s in coords:
                    y_ref = y_vars.get((o_ref.id, d, s))
                    y_other = y_vars.get((o_other.id, d, s))
                    if same_shape:
                        if y_ref is not None and y_other is not None:
                            model.Add(y_ref == y_other)
                        elif y_ref is not None and y_other is None:
                            model.Add(y_ref == 0)
                        elif y_ref is None and y_other is not None:
                            model.Add(y_other == 0)
                    else:
                        if y_ref is not None and y_other is not None:
                            model.Add(y_other <= y_ref)
                        elif y_ref is None and y_other is not None:
                            model.Add(y_other == 0)

    def _apply_hod_rules(
        self,
        model: "cp_model.CpModel",
        y_vars: Dict[Tuple[str, int, int], Any],
        x_vars: Dict[Tuple[str, str, int, int], Any],
        y_by_offering: Dict[str, List[Tuple[int, int, Any]]],
        edu_slot_cover: Dict[Tuple[str, int, int], List[Any]],
        soft_terms: List[Any],
        use_assumptions: bool = False,
    ) -> Tuple[List[Any], Dict[int, Tuple[str, str]]]:
        """
        Enforces all 5 HOD rule types cleanly. If use_assumptions=True, hard rules
        are gated behind boolean assumption literals for MUS extraction.
        """
        assumptions: List[Any] = []
        lit_map: Dict[int, Tuple[str, str]] = {}

        def _register_assumption(rule: HODRule, desc: str) -> Any:
            lit = model.NewBoolVar(f"assume_rule_{rule.id}_{len(assumptions)}")
            assumptions.append(lit)
            lit_map[lit.Index()] = (rule.id, desc)
            return lit

        for r_idx, rule in enumerate(self.active_rules):
            off_id = rule.offeringId or rule.courseOfferingId
            edu_id = rule.educatorId
            w = max(1, int(round(rule.weight)))

            if rule.ruleType == "TEMPORAL_BLACKOUT":
                # In primary mode hard blackouts were already pruned; in MUS mode variables are kept so we enforce & tag
                if not use_assumptions and rule.isHard:
                    continue
                target_days = {rule.targetDay} if rule.targetDay is not None else set(self.days)
                target_slot = rule.targetSlot
                matching_vars: List[Any] = []

                target_offs = (
                    [self.offering_map[off_id]]
                    if off_id and off_id in self.offering_map
                    else [o for o in self.payload.offerings if edu_id and o.educatorId == edu_id]
                )
                for o in target_offs:
                    dur = o.sessionDurationSlots
                    for d, s, yv in y_by_offering.get(o.id, []):
                        if d not in target_days:
                            continue
                        if target_slot is None or (s <= target_slot < s + dur):
                            matching_vars.append(yv)

                if matching_vars:
                    if rule.isHard:
                        lit = _register_assumption(
                            rule,
                            f"Rule '{rule.id}' (TEMPORAL_BLACKOUT) forbids {'offering ' + off_id if off_id else 'educator ' + str(edu_id)} on day {rule.targetDay}"
                            + (f" slot {target_slot}" if target_slot is not None else ""),
                        )
                        model.Add(sum(matching_vars) == 0).OnlyEnforceIf(lit)
                    else:
                        soft_terms.append(w * sum(matching_vars))

            elif rule.ruleType == "WEEKLY_QUOTA":
                if rule.quotaCount is None:
                    continue
                q = int(rule.quotaCount)
                if off_id and off_id in self.offering_map:
                    o_vars = [yv for _, _, yv in y_by_offering.get(off_id, [])]
                    if rule.isHard:
                        if use_assumptions:
                            lit = _register_assumption(
                                rule,
                                f"Rule '{rule.id}' (WEEKLY_QUOTA={q}) on offering {off_id} (base quota={self.offering_map[off_id].sessionsPerWeek})",
                            )
                            model.Add(sum(o_vars) == q).OnlyEnforceIf(lit)
                        else:
                            model.Add(sum(o_vars) == q)
                    else:
                        diff = model.NewIntVar(0, 50, f"wq_diff_{r_idx}")
                        model.Add(diff >= sum(o_vars) - q)
                        model.Add(diff >= q - sum(o_vars))
                        soft_terms.append(w * diff)
                elif edu_id and edu_id in self.educator_map:
                    e_vars = [
                        yv
                        for o in self.payload.offerings
                        if o.educatorId == edu_id
                        for _, _, yv in y_by_offering.get(o.id, [])
                    ]
                    if rule.isHard:
                        if use_assumptions:
                            lit = _register_assumption(
                                rule,
                                f"Rule '{rule.id}' (WEEKLY_QUOTA <= {q}) on educator {edu_id}",
                            )
                            model.Add(sum(e_vars) <= q).OnlyEnforceIf(lit)
                        else:
                            model.Add(sum(e_vars) <= q)
                    else:
                        excess = model.NewIntVar(0, 50, f"wq_ex_{r_idx}")
                        model.Add(excess >= sum(e_vars) - q)
                        soft_terms.append(w * excess)

            elif rule.ruleType == "DAILY_DISPERSION":
                max_per_day = int(rule.quotaCount or rule.targetDuration or 1)
                target_offs = (
                    [self.offering_map[off_id]]
                    if off_id and off_id in self.offering_map
                    else [o for o in self.payload.offerings if edu_id and o.educatorId == edu_id]
                )
                if not target_offs:
                    continue
                lit = (
                    _register_assumption(
                        rule,
                        f"Rule '{rule.id}' (DAILY_DISPERSION max {max_per_day}/day) on {'offering ' + off_id if off_id else 'educator ' + str(edu_id)}",
                    )
                    if (rule.isHard and use_assumptions)
                    else None
                )
                for o in target_offs:
                    for d in self.days:
                        day_vars = [yv for dd, _, yv in y_by_offering.get(o.id, []) if dd == d]
                        if len(day_vars) <= max_per_day:
                            continue
                        if rule.isHard:
                            c = model.Add(sum(day_vars) <= max_per_day)
                            if lit is not None:
                                c.OnlyEnforceIf(lit)
                        else:
                            ex = model.NewIntVar(0, len(day_vars), f"dd_ex_{r_idx}_{o.id}_{d}")
                            model.Add(ex >= sum(day_vars) - max_per_day)
                            soft_terms.append(w * ex)

            elif rule.ruleType == "CONTIGUOUS_BLOCK":
                if not off_id or off_id not in self.offering_map:
                    continue
                off = self.offering_map[off_id]
                dur = off.sessionDurationSlots
                lit = (
                    _register_assumption(
                        rule,
                        f"Rule '{rule.id}' (CONTIGUOUS_BLOCK) on offering {off_id}",
                    )
                    if (rule.isHard and use_assumptions)
                    else None
                )

                if off.sessionsPerWeek == 1:
                    candidates = [
                        yv
                        for d, s, yv in y_by_offering.get(off_id, [])
                        if (rule.targetDay is None or d == rule.targetDay)
                        and (rule.targetSlot is None or s == rule.targetSlot)
                    ]
                    if rule.isHard:
                        if not candidates:
                            c = model.Add(sum([]) >= 1)  # impossible
                            if lit is not None:
                                c.OnlyEnforceIf(lit)
                        elif lit is not None:
                            model.Add(sum(candidates) >= 1).OnlyEnforceIf(lit)
                        else:
                            model.AddExactlyOne(candidates)
                    else:
                        if not candidates:
                            soft_terms.append(w)
                        else:
                            covered = model.NewBoolVar(f"cb_cov_{r_idx}")
                            model.Add(sum(candidates) >= covered)
                            soft_terms.append(w * (1 - covered))
                    continue

                # sessionsPerWeek >= 2: schedule contiguous block(s) in the same venue without breaks
                block_len = min(int(rule.targetDuration or off.sessionsPerWeek), off.sessionsPerWeek)
                if block_len < 2:
                    block_len = min(2, off.sessionsPerWeek)

                cand_venues = self._get_candidate_venues(off)
                target_days = [rule.targetDay] if rule.targetDay is not None else self.days
                block_vars: List[Any] = []

                for d in target_days:
                    if d not in self.days:
                        continue
                    start_slots = (
                        [rule.targetSlot] if rule.targetSlot is not None else list(range(self.slots_per_day))
                    )
                    for s_start in start_slots:
                        if s_start is None:
                            continue
                        total_span = block_len * dur
                        if not self._is_valid_start_slot(total_span, s_start):
                            continue
                        # Ensure educator available for entire span
                        if not self._is_educator_available(off.educatorId, d, s_start, total_span):
                            continue

                        for v in cand_venues:
                            if not self._is_venue_available(v.id, d, s_start, total_span):
                                continue
                            part_x = []
                            valid_parts = True
                            for m in range(block_len):
                                ps = s_start + m * dur
                                xv = x_vars.get((off_id, v.id, d, ps))
                                if xv is None:
                                    valid_parts = False
                                    break
                                part_x.append(xv)
                            if not valid_parts:
                                continue

                            bvar = model.NewBoolVar(f"cblock_{r_idx}_{v.id}_{d}_{s_start}")
                            for xv in part_x:
                                model.AddImplication(bvar, xv)
                            block_vars.append(bvar)

                if rule.isHard:
                    if not block_vars:
                        c = model.Add(sum([]) >= 1)
                        if lit is not None:
                            c.OnlyEnforceIf(lit)
                    elif block_len == off.sessionsPerWeek:
                        if lit is not None:
                            model.Add(sum(block_vars) == 1).OnlyEnforceIf(lit)
                        else:
                            model.AddExactlyOne(block_vars)
                    else:
                        if lit is not None:
                            model.Add(sum(block_vars) >= 1).OnlyEnforceIf(lit)
                        else:
                            model.Add(sum(block_vars) >= 1)
                else:
                    if not block_vars:
                        soft_terms.append(w)
                    else:
                        has_block = model.NewBoolVar(f"cb_soft_{r_idx}")
                        model.Add(sum(block_vars) >= has_block)
                        soft_terms.append(w * (1 - has_block))

            elif rule.ruleType == "PREFERRED_TIMESLOT":
                target_days = {rule.targetDay} if rule.targetDay is not None else set(self.days)
                target_slot = rule.targetSlot
                matching_vars = []
                if off_id and off_id in self.offering_map:
                    dur = self.offering_map[off_id].sessionDurationSlots
                    for d, s, yv in y_by_offering.get(off_id, []):
                        if d in target_days and (target_slot is None or s <= target_slot < s + dur):
                            matching_vars.append(yv)
                elif edu_id and edu_id in self.educator_map:
                    for d in target_days:
                        if target_slot is not None:
                            matching_vars.extend(edu_slot_cover.get((edu_id, d, target_slot), []))
                        else:
                            for p in range(self.slots_per_day):
                                matching_vars.extend(edu_slot_cover.get((edu_id, d, p), []))

                if rule.isHard:
                    lit = (
                        _register_assumption(
                            rule,
                            f"Rule '{rule.id}' (PREFERRED_TIMESLOT hard) at day={rule.targetDay} slot={rule.targetSlot}",
                        )
                        if use_assumptions
                        else None
                    )
                    if not matching_vars:
                        c = model.Add(sum([]) >= 1)
                        if lit is not None:
                            c.OnlyEnforceIf(lit)
                    elif lit is not None:
                        model.Add(sum(matching_vars) >= 1).OnlyEnforceIf(lit)
                    else:
                        model.Add(sum(matching_vars) >= 1)
                else:
                    if not matching_vars:
                        soft_terms.append(w)
                    else:
                        cov = model.NewBoolVar(f"pref_{r_idx}")
                        model.Add(sum(matching_vars) >= cov)
                        soft_terms.append(w * (1 - cov))

        return assumptions, lit_map

    def _solve_mus_core(self, time_limit: float) -> Tuple[str, List[str]]:
        """
        Builds an un-pruned assumption-tagged feasibility model and runs single-worker
        CP-SAT to extract SufficientAssumptionsForInfeasibility (MUS core).
        """
        model = cp_model.CpModel()
        y_vars: Dict[Tuple[str, int, int], Any] = {}
        x_vars: Dict[Tuple[str, str, int, int], Any] = {}
        y_by_offering: Dict[str, List[Tuple[int, int, Any]]] = {}

        assumptions: List[Any] = []
        lit_map: Dict[int, Tuple[str, str]] = {}  # lit_index -> (rule_id_or_empty, description)

        for o in self.payload.offerings:
            cand_venues = self._get_candidate_venues(o)
            if not cand_venues:
                return (
                    f"Offering '{o.courseCode or o.id}' ({o.id}) cannot be scheduled: no venues match type '{o.requiredVenueTypeId}' and headcount {self._compute_headcount(o)}.",
                    [],
                )
            dur = o.sessionDurationSlots
            starts = self._get_valid_starts(dur)
            o_y_list: List[Tuple[int, int, Any]] = []
            for d, s in starts:
                if not self._is_educator_available(o.educatorId, d, s, dur):
                    continue
                avail_venues = [v for v in cand_venues if self._is_venue_available(v.id, d, s, dur)]
                if not avail_venues:
                    continue
                if len(avail_venues) == 1:
                    v0 = avail_venues[0]
                    var = model.NewBoolVar(f"mx_{o.id}_{v0.id}_{d}_{s}")
                    x_vars[(o.id, v0.id, d, s)] = var
                    y_vars[(o.id, d, s)] = var
                    o_y_list.append((d, s, var))
                else:
                    yv = model.NewBoolVar(f"my_{o.id}_{d}_{s}")
                    y_vars[(o.id, d, s)] = yv
                    o_y_list.append((d, s, yv))
                    v_vars = []
                    for v in avail_venues:
                        xv = model.NewBoolVar(f"mx_{o.id}_{v.id}_{d}_{s}")
                        x_vars[(o.id, v.id, d, s)] = xv
                        v_vars.append(xv)
                    model.AddExactlyOne(v_vars + [yv.Not()])

            y_by_offering[o.id] = o_y_list
            a_off = model.NewBoolVar(f"a_off_{o.id}")
            assumptions.append(a_off)
            lit_map[a_off.Index()] = (
                o.id,
                f"Offering '{o.courseCode or o.id}' ({o.id}) weekly quota ({o.sessionsPerWeek} sessions)",
            )
            model.Add(sum(v for _, _, v in o_y_list) == o.sessionsPerWeek).OnlyEnforceIf(a_off)

        edu_slot_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        venue_slot_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        cohort_core_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        subgroup_cover: Dict[Tuple[str, int, int], List[Any]] = {}
        basket_cohort_cover: Dict[Tuple[str, str, int, int], List[Any]] = {}

        for o in self.payload.offerings:
            dur = o.sessionDurationSlots
            baskets = self.offering_baskets.get(o.id, set())
            is_elective = bool(baskets)
            for d, s, yv in y_by_offering[o.id]:
                for p in range(s, s + dur):
                    edu_slot_cover.setdefault((o.educatorId, d, p), []).append(yv)
                    if o.studentGroupId:
                        subgroup_cover.setdefault((o.studentGroupId, d, p), []).append(yv)
                    elif not is_elective:
                        cohort_core_cover.setdefault((o.cohortId, d, p), []).append(yv)
                    else:
                        for b_id in baskets:
                            b_obj = self.basket_map.get(b_id)
                            c_ids = b_obj.cohortIds if b_obj and b_obj.cohortIds else [o.cohortId]
                            for cid in c_ids:
                                basket_cohort_cover.setdefault((cid, b_id, d, p), []).append(yv)

        for (off_id, v_id, d, s), xv in x_vars.items():
            dur = self.offering_map[off_id].sessionDurationSlots
            for p in range(s, s + dur):
                venue_slot_cover.setdefault((v_id, d, p), []).append(xv)

        for cover in venue_slot_cover.values():
            if len(cover) >= 2:
                model.AddAtMostOne(cover)

        edu_day_vars: Dict[Tuple[str, int], List[Any]] = {}
        edu_week_vars: Dict[str, List[Any]] = {}
        for (e_id, d, p), cover in edu_slot_cover.items():
            if len(cover) == 1:
                t_var = cover[0]
            else:
                t_var = model.NewBoolVar(f"mt_{e_id}_{d}_{p}")
                model.AddExactlyOne(cover + [t_var.Not()])
            edu_day_vars.setdefault((e_id, d), []).append(t_var)
            edu_week_vars.setdefault(e_id, []).append(t_var)

        for e in self.payload.educators:
            for d in self.days:
                d_vars = edu_day_vars.get((e.id, d), [])
                if len(d_vars) > e.maxHoursPerDay:
                    a_ed = model.NewBoolVar(f"a_ed_{e.id}_{d}")
                    assumptions.append(a_ed)
                    lit_map[a_ed.Index()] = (e.id, f"Educator '{e.name}' daily cap ({e.maxHoursPerDay} hrs) on day {d}")
                    model.Add(sum(d_vars) <= e.maxHoursPerDay).OnlyEnforceIf(a_ed)
            w_vars = edu_week_vars.get(e.id, [])
            if len(w_vars) > e.maxHoursPerWeek:
                a_ew = model.NewBoolVar(f"a_ew_{e.id}")
                assumptions.append(a_ew)
                lit_map[a_ew.Index()] = (e.id, f"Educator '{e.name}' weekly cap ({e.maxHoursPerWeek} hrs)")
                model.Add(sum(w_vars) <= e.maxHoursPerWeek).OnlyEnforceIf(a_ew)

        cohort_core_busy: Dict[Tuple[str, int, int], Any] = {}
        for (c_id, d, p), cover in cohort_core_cover.items():
            if len(cover) == 1:
                cohort_core_busy[(c_id, d, p)] = cover[0]
            else:
                c_busy = model.NewBoolVar(f"mc_{c_id}_{d}_{p}")
                model.AddExactlyOne(cover + [c_busy.Not()])
                cohort_core_busy[(c_id, d, p)] = c_busy

        for (g_id, d, p), sub_cover in subgroup_cover.items():
            grp = self.student_group_map.get(g_id)
            clique = list(sub_cover)
            if grp is not None:
                c_busy = cohort_core_busy.get((grp.cohortId, d, p))
                if c_busy is not None:
                    clique.append(c_busy)
            if len(clique) >= 2:
                model.AddAtMostOne(clique)

        baskets_per_cohort_slot: Dict[Tuple[str, int, int], List[Any]] = {}
        for (c_id, b_id, d, p), b_cover in basket_cohort_cover.items():
            if len(b_cover) == 1:
                b_active = b_cover[0]
            else:
                b_active = model.NewBoolVar(f"mb_{c_id}_{b_id}_{d}_{p}")
                for bv in b_cover:
                    model.AddImplication(bv, b_active)
            baskets_per_cohort_slot.setdefault((c_id, d, p), []).append(b_active)

        for (c_id, d, p), b_actives in baskets_per_cohort_slot.items():
            c_busy = cohort_core_busy.get((c_id, d, p))
            clique = list(b_actives) + ([c_busy] if c_busy is not None else [])
            if len(clique) >= 2:
                model.AddAtMostOne(clique)

        for (g_id, d, p), sub_cover in subgroup_cover.items():
            grp = self.student_group_map.get(g_id)
            if grp is not None:
                b_actives = baskets_per_cohort_slot.get((grp.cohortId, d, p))
                if b_actives:
                    model.AddAtMostOne(list(sub_cover) + list(b_actives))

        self._apply_elective_basket_sync(model, y_vars)

        rule_assumptions, rule_lit_map = self._apply_hod_rules(
            model=model,
            y_vars=y_vars,
            x_vars=x_vars,
            y_by_offering=y_by_offering,
            edu_slot_cover=edu_slot_cover,
            soft_terms=[],
            use_assumptions=True,
        )
        assumptions.extend(rule_assumptions)
        lit_map.update(rule_lit_map)

        # Fixed sessions also under assumption
        for fs in (self.payload.fixedSessions or []):
            fd = fs.dayOfWeek if fs.dayOfWeek is not None else fs.day
            fp = fs.startSlotIndex if fs.startSlotIndex is not None else fs.slot
            if fd is None or fp is None:
                continue
            target_var = None
            if fs.venueId and (fs.courseOfferingId, fs.venueId, int(fd), int(fp)) in x_vars:
                target_var = x_vars[(fs.courseOfferingId, fs.venueId, int(fd), int(fp))]
            elif (fs.courseOfferingId, int(fd), int(fp)) in y_vars:
                target_var = y_vars[(fs.courseOfferingId, int(fd), int(fp))]
            if target_var is not None:
                a_fix = model.NewBoolVar(f"a_fix_{fs.courseOfferingId}_{fd}_{fp}")
                assumptions.append(a_fix)
                lit_map[a_fix.Index()] = ("", f"Pinned session for offering {fs.courseOfferingId} at day={fd} slot={fp}")
                model.Add(target_var == 1).OnlyEnforceIf(a_fix)

        if assumptions:
            model.AddAssumptions(assumptions)

        mus_solver = cp_model.CpSolver()
        mus_solver.parameters.max_time_in_seconds = float(min(10.0, max(3.0, time_limit)))
        mus_solver.parameters.num_search_workers = 1  # Single worker guarantees clean assumption core
        mus_solver.parameters.random_seed = 42
        mus_status = mus_solver.Solve(model)

        core_rule_ids: List[str] = []
        core_descriptions: List[str] = []
        if mus_status == cp_model.INFEASIBLE:
            sufficient = mus_solver.SufficientAssumptionsForInfeasibility()
            for lit_idx in sufficient:
                if lit_idx in lit_map:
                    r_id, desc = lit_map[lit_idx]
                    if r_id and r_id not in core_rule_ids:
                        core_rule_ids.append(r_id)
                    if desc not in core_descriptions:
                        core_descriptions.append(desc)

        fallback_diag = self._synthesize_fallback_infeasibility()
        if core_descriptions:
            explanation = (
                "Schedule Conflict Detected (Infeasible). Minimal conflicting constraint core: "
                + "; ".join(core_descriptions)
                + (f". Structural note: {fallback_diag}" if "Structural overload" in fallback_diag else "")
            )
            return explanation, core_rule_ids

        return fallback_diag, core_rule_ids

    def _synthesize_fallback_infeasibility(self) -> str:
        """Synthesizes structural deficit hints (capacity, educator/cohort hours, venue type shortage)."""
        diagnostics: List[str] = []
        total_grid_slots = len(self.days) * self.slots_per_day

        for e in self.payload.educators:
            assigned_hours = sum(
                o.sessionsPerWeek * o.sessionDurationSlots
                for o in self.payload.offerings
                if o.educatorId == e.id
            )
            avail_slots = total_grid_slots - len(self.educator_unavail.get(e.id, set()))
            effective_cap = min(e.maxHoursPerWeek, len(self.days) * e.maxHoursPerDay, avail_slots)
            if assigned_hours > effective_cap:
                diagnostics.append(
                    f"Structural overload on Educator '{e.name}': assigned {assigned_hours} hrs/wk, max available is {effective_cap} hrs"
                )

        cohort_hours: Dict[str, int] = {}
        for o in self.payload.offerings:
            if not o.studentGroupId and not self.offering_baskets.get(o.id):
                cohort_hours[o.cohortId] = cohort_hours.get(o.cohortId, 0) + (
                    o.sessionsPerWeek * o.sessionDurationSlots
                )
        for cid, hrs in cohort_hours.items():
            if hrs > total_grid_slots:
                c = self.cohort_map.get(cid)
                diagnostics.append(
                    f"Structural overload on Cohort '{c.code if c else cid}': requires {hrs} core hrs in a {total_grid_slots}-slot week"
                )

        # Venue-type capacity check
        hours_by_vtype: Dict[str, int] = {}
        for o in self.payload.offerings:
            hours_by_vtype[o.requiredVenueTypeId] = (
                hours_by_vtype.get(o.requiredVenueTypeId, 0)
                + o.sessionsPerWeek * o.sessionDurationSlots
            )
        supply_by_vtype: Dict[str, int] = {}
        for v in self.payload.venues:
            supply_by_vtype[v.venueTypeId] = supply_by_vtype.get(v.venueTypeId, 0) + (
                total_grid_slots - len(self.venue_unavail.get(v.id, set()))
            )
        for vtype, req_hrs in hours_by_vtype.items():
            sup_hrs = supply_by_vtype.get(vtype, 0)
            if req_hrs > sup_hrs:
                diagnostics.append(
                    f"Venue type '{vtype}' deficit: offerings require {req_hrs} room-hours, supply is {sup_hrs}"
                )

        if diagnostics:
            return "Infeasible schedule: " + "; ".join(diagnostics) + "."
        return (
            "Infeasible schedule: hard constraints (educator, room, cohort, and HOD rule intersections) "
            "leave zero valid allocations. Review overlapping HOD rules or unavailable slot windows."
        )

    def _extract_sessions(
        self,
        solver: "cp_model.CpSolver",
        x_vars: Dict[Tuple[str, str, int, int], Any],
    ) -> List[SolveResultSession]:
        sessions: List[SolveResultSession] = []
        for (off_id, v_id, d, s), x_var in x_vars.items():
            if solver.Value(x_var) == 1:
                o = self.offering_map[off_id]
                course_obj = self.course_map.get(o.courseId or "")
                raw_type = (course_obj.type if course_obj and course_obj.type else "LECTURE").upper()
                session_type_map = {
                    "THEORY": "LECTURE",
                    "ELECTIVE": "LECTURE",
                    "LAB": "PRACTICAL",
                    "PRACTICAL": "PRACTICAL",
                    "TUTORIAL": "TUTORIAL",
                    "LECTURE": "LECTURE",
                }
                mapped_session_type = session_type_map.get(
                    raw_type,
                    "PRACTICAL" if (o.sessionDurationSlots > 1 or o.studentGroupId) else "LECTURE",
                )
                sessions.append(
                    SolveResultSession(
                        courseOfferingId=off_id,
                        courseId=o.courseId,
                        educatorId=o.educatorId,
                        venueId=v_id,
                        cohortId=o.cohortId,
                        studentGroupId=o.studentGroupId,
                        dayOfWeek=d,
                        day=d,
                        startSlotIndex=s,
                        slot=s,
                        durationSlots=o.sessionDurationSlots,
                        duration=o.sessionDurationSlots,
                        sessionType=mapped_session_type,
                    )
                )
        sessions.sort(
            key=lambda s: (s.dayOfWeek, s.startSlotIndex, s.cohortId, s.courseOfferingId, s.venueId)
        )
        return sessions

    def _solve_internal(self) -> SolveResult:
        opts = self.payload.solveOptions
        time_limit = float(
            (opts.timeLimitSeconds if opts and opts.timeLimitSeconds else None)
            or self.payload.timeLimitSeconds
            or 30
        )
        workers = int((opts.searchWorkers if opts and opts.searchWorkers else 4))

        start_ts = time.perf_counter()
        status, solver, model, y_vars, x_vars, build_ms, first_solution_ms, structural_issues = self._build_and_solve_primary(
            time_limit=time_limit,
            workers=workers,
            include_spare=False,
        )

        # Overflow fallback: only admit isSpare venues if primary capacity proved structurally/CP-SAT infeasible
        has_spare_venues = any(v.isSpare for v in self.payload.venues)
        cancelled_early = self.cancel_event is not None and self.cancel_event.is_set()
        if (
            not cancelled_early
            and has_spare_venues
            and (status == cp_model.INFEASIBLE or bool(structural_issues))
        ):
            status, solver, model, y_vars, x_vars, build_ms, first_solution_ms, structural_issues = self._build_and_solve_primary(
                time_limit=time_limit,
                workers=workers,
                include_spare=True,
            )

        solve_ms = (time.perf_counter() - start_ts) * 1000.0
        peak_rss = _get_rss_mb()

        proto = model.Proto()
        num_vars = len(proto.variables)
        num_constraints = len(proto.constraints)

        if self.cancel_event is not None and self.cancel_event.is_set():
            return SolveResult(
                status="CANCELLED",
                solveTimeMs=round(solve_ms, 2),
                metrics=SolverMetrics(
                    status="CANCELLED",
                    solveTimeMs=round(solve_ms, 2),
                    buildTimeMs=round(build_ms, 2),
                    numVariables=num_vars,
                    numConstraints=num_constraints,
                    peakMemoryMb=peak_rss,
                ),
                musExplanation="Solve cancelled by caller.",
            )

        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            status_str = "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE"
            sessions = self._extract_sessions(solver, x_vars)
            obj_val = float(solver.ObjectiveValue())
            best_bound = float(solver.BestObjectiveBound())
            if status == cp_model.OPTIMAL:
                gap_pct = 0.0
            elif abs(obj_val) > 1e-9:
                gap_pct = round(max(0.0, (obj_val - best_bound) / abs(obj_val) * 100.0), 4)
            else:
                gap_pct = 0.0

            retained = 0
            hint_keys = {
                (
                    hs.courseOfferingId,
                    int(hs.dayOfWeek if hs.dayOfWeek is not None else hs.day),
                    int(hs.startSlotIndex if hs.startSlotIndex is not None else hs.slot),
                    hs.venueId,
                )
                for hs in ((self.payload.warmStartSessions or []) + (self.payload.fixedSessions or []))
                if (hs.dayOfWeek is not None or hs.day is not None)
                and (hs.startSlotIndex is not None or hs.slot is not None)
            }
            if hint_keys:
                for sess in sessions:
                    if (
                        (sess.courseOfferingId, sess.dayOfWeek, sess.startSlotIndex, sess.venueId) in hint_keys
                        or (sess.courseOfferingId, sess.dayOfWeek, sess.startSlotIndex, None) in hint_keys
                    ):
                        retained += 1

            return SolveResult(
                status=status_str,
                solveTimeMs=round(solve_ms, 2),
                objectiveValue=round(obj_val, 2),
                gapPercent=gap_pct,
                sessions=sessions,
                metrics=SolverMetrics(
                    status=status_str,
                    solveTimeMs=round(solve_ms, 2),
                    firstSolutionTimeMs=first_solution_ms,
                    objectiveValue=round(obj_val, 2),
                    gapPercent=gap_pct,
                    bestBound=round(best_bound, 2),
                    buildTimeMs=round(build_ms, 2),
                    numVariables=num_vars,
                    numConstraints=num_constraints,
                    retainedFromWarmStart=retained if hint_keys else None,
                    peakMemoryMb=_get_rss_mb() or peak_rss,
                ),
            )

        if status == cp_model.INFEASIBLE:
            if structural_issues and not self.active_rules:
                mus_explanation = " ".join(structural_issues) + " " + self._synthesize_fallback_infeasibility()
                core_rule_ids: List[str] = []
            else:
                mus_explanation, core_rule_ids = self._solve_mus_core(time_limit=time_limit)
                if structural_issues and "offering" not in mus_explanation.lower():
                    mus_explanation = " ".join(structural_issues) + " " + mus_explanation

            total_ms = (time.perf_counter() - start_ts) * 1000.0
            return SolveResult(
                status="INFEASIBLE",
                solveTimeMs=round(total_ms, 2),
                objectiveValue=0.0,
                gapPercent=0.0,
                sessions=[],
                metrics=SolverMetrics(
                    status="INFEASIBLE",
                    solveTimeMs=round(total_ms, 2),
                    buildTimeMs=round(build_ms, 2),
                    numVariables=num_vars,
                    numConstraints=num_constraints,
                    peakMemoryMb=_get_rss_mb() or peak_rss,
                ),
                musExplanation=mus_explanation,
                conflictingRuleIds=core_rule_ids,
                musCoreRuleIds=core_rule_ids,
            )

        if status == cp_model.MODEL_INVALID:
            val_msg = model.Validate()
            return SolveResult(
                status="MODEL_INVALID",
                solveTimeMs=round(solve_ms, 2),
                metrics=SolverMetrics(
                    status="MODEL_INVALID",
                    solveTimeMs=round(solve_ms, 2),
                    buildTimeMs=round(build_ms, 2),
                    numVariables=num_vars,
                    numConstraints=num_constraints,
                    peakMemoryMb=peak_rss,
                ),
                musExplanation=f"CP-SAT model invalid: {val_msg}",
            )

        # UNKNOWN status: differentiate time limit reached vs generic unknown
        wall_sec = solver.WallTime()
        is_timeout = wall_sec >= (time_limit * 0.85) or solve_ms >= (time_limit * 850.0)
        final_status = "TIMEOUT" if is_timeout else "UNKNOWN"
        return SolveResult(
            status=final_status,
            solveTimeMs=round(solve_ms, 2),
            objectiveValue=0.0,
            gapPercent=0.0,
            sessions=[],
            metrics=SolverMetrics(
                status=final_status,
                solveTimeMs=round(solve_ms, 2),
                buildTimeMs=round(build_ms, 2),
                numVariables=num_vars,
                numConstraints=num_constraints,
                peakMemoryMb=peak_rss,
            ),
            musExplanation=(
                f"Solver exceeded time limit ({time_limit}s) without finding a feasible solution."
                if final_status == "TIMEOUT"
                else "Solver halted in UNKNOWN state without finding a feasible solution."
            ),
        )
