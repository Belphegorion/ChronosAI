# 07. Parameterized Solver Architecture & Invariant Formulations

**Status**: SPECIFICATION  
**Component**: Python Solver Worker (`apps/solver/`)  
**Engine**: Google OR-Tools CP-SAT (Constraint Programming over Satisfiability)  
**Input**: Self-Contained Parameterized JSON Payload (`SolveRequestPayload`)  

---

## 1. Parameterized Solve Request JSON Schema

The Python solver worker is completely decoupled from database queries and has **zero hardcoded matrix dimensions**. The Express API Gateway builds a self-contained payload via `SolveRequestBuilder`:

```typescript
export interface SolveRequestPayload {
  institutionId: string;
  jobId: string;
  timeConfig: {
    days: number[];              // e.g. [1, 2, 3, 4, 5]
    slotsPerDay: number;         // e.g. 7
    breaks: { afterSlot: number; durationMinutes: number }[];
  };
  cohorts: {
    id: string;
    code: string;
    headcount: number;
  }[];
  studentGroups: {
    id: string;
    cohortId: string;
    code: string;
    headcount: number;
  }[];
  educators: {
    id: string;
    code: string;
    name: string;
    maxHoursPerDay: number;
    maxHoursPerWeek: number;
    unavailableSlots: { day: number; slot: number }[];
    preferredSlots: { day: number; slot: number }[];
  }[];
  venues: {
    id: string;
    code: string;
    capacity: number;
    venueTypeId: string;
    unavailableSlots: { day: number; slot: number }[];
  }[];
  offerings: {
    id: string;
    courseCode: string;
    courseName: string;
    cohortId: string;
    studentGroupId?: string;
    educatorId: string;
    electiveBasketId?: string;
    sessionsPerWeek: number;
    sessionDurationSlots: number; // 1, 2, or 3
    requiredVenueTypeId: string;
    pinnedVenueId?: string;
  }[];
  electiveBaskets: {
    id: string;
    code: string;
    offeringIds: string[];
  }[];
  dynamicRules: {
    id: string;
    ruleType: 'CONTIGUOUS_BLOCK' | 'TEMPORAL_BLACKOUT' | 'WEEKLY_QUOTA' | 'DAILY_DISPERSION';
    offeringId?: string;
    educatorId?: string;
    targetDay?: number;
    targetDuration?: number;
    quotaCount?: number;
    isHard: boolean;
    weight: number;
  }[];
  softWeights: {
    minimizeEducatorGaps: number;
    balanceDailyLoad: number;
    honorPreferences: number;
  };
  timeLimitSeconds: number;
}
```

---

## 2. Decision Variables

Let:
- $S$: Set of all discrete session units to be scheduled.
- $V$: Set of all physical venues.
- $D$: Set of active days $\{1, \dots, |D|\}$.
- $P$: Set of periods per day $\{0, \dots, \text{slotsPerDay}-1\}$.
- $T = D \times P$: Set of all weekly timeslot coordinates $(d, p)$.

### Primary Boolean Decision Variable
$$X_{s, v, t} \in \{0, 1\} \quad \forall s \in S, \forall v \in V, \forall t \in T$$
Where $X_{s, v, t} = 1$ if and only if session $s$ is assigned to venue $v$ at timeslot $t$.

---

## 3. Hard Mathematical Invariants

### Invariant 1: Mandatory Session Assignment
Every required session must be assigned to exactly one venue and one valid timeslot:
$$\sum_{v \in V} \sum_{t \in T} X_{s, v, t} = 1 \quad \forall s \in S$$

### Invariant 2: Educator Non-Overlap (Zero Double-Booking)
An educator can teach at most one session at any given timeslot:
$$\sum_{s \in S_e} \sum_{v \in V} X_{s, v, t} \le 1 \quad \forall e \in E, \forall t \in T$$

### Invariant 3: Venue Non-Overlap (Zero Room Collision)
A venue can host at most one session at any given timeslot:
$$\sum_{s \in S} X_{s, v, t} \le 1 \quad \forall v \in V, \forall t \in T$$

### Invariant 4: Cohort Non-Overlap (Zero Student Clash)
A student cohort can attend at most one whole-cohort core session at any given timeslot:
$$\sum_{s \in S_c} \sum_{v \in V} X_{s, v, t} \le 1 \quad \forall c \in C, \forall t \in T$$

### Invariant 5: Venue Suitability & Seating Capacity
A session can only be assigned to a venue that matches its required facility type and accommodates its student headcount:
$$X_{s, v, t} = 0 \quad \text{if } \text{venueType}(v) \ne \text{requiredType}(s) \lor \text{capacity}(v) < \text{headcount}(s)$$

---

## 4. Advanced Invariants & Policy Modeling

### Invariant 6: Break Handling & No-Straddle Invariant
Let $T_{\text{break}} \subset T$ be the set of timeslots designated as non-teaching break periods.
1. No session may be scheduled during a break:
   $$\sum_{s \in S} \sum_{v \in V} X_{s, v, t} = 0 \quad \forall t \in T_{\text{break}}$$
2. **Multi-Slot Straddle Prohibition**:
   For any multi-slot session $s$ with duration $K > 1$ (e.g. 2-hour lab):
   If session $s$ starts at $(d, p)$, its subsequent contiguous parts occupy $(d, p+1), \dots, (d, p+K-1)$ in the identical venue $v$.
   The solver enforces:
   $$(d, p+k) \notin T_{\text{break}} \quad \text{and} \quad p+k < \text{slotsPerDay} \quad \forall k \in \{0, \dots, K-1\}$$
   *Consequence*: Multi-hour experiments are mathematically guaranteed never to be bisected by lunch or fragmented across the end of a day.

### Invariant 7: Elective Basket Concurrency & Venue Exclusivity
For each Elective Basket $B$ containing elective offerings $\{s_1, s_2, \dots, s_m\}$:
1. **Synchronized Timeslots**: All electives in the basket must be scheduled at the exact same timeslot:
   $$\sum_{v \in V} X_{s_i, v, t} = \sum_{v' \in V} X_{s_j, v', t} \quad \forall s_i, s_j \in B, \forall t \in T$$
2. **Distinct Venues**: Elective courses in the same basket must occupy distinct venues:
   $$X_{s_i, v, t} + X_{s_j, v, t} \le 1 \quad \forall s_i \ne s_j \in B, \forall v \in V, \forall t \in T$$
3. **Distinct Educators**: Instructors delivering courses within the basket cannot overlap:
   $$\text{educator}(s_i) \ne \text{educator}(s_j) \quad \forall s_i \ne s_j \in B$$

### Invariant 8: Student Group (Lab Batch) Subgroup Exclusivity
Let cohort $c$ be partitioned into student groups $\{g_1, g_2\}$ (e.g. Batch A1 and Batch A2).
1. Subgroup practicals can run concurrently (in distinct labs) or staggered across different slots.
2. **Whole-Cohort Core Lecture Exclusion**:
   A subgroup session $s_g$ can NEVER collide with a whole-cohort lecture $s_{\text{core}}$:
   $$\sum_{v \in V} X_{s_g, v, t} + \sum_{v' \in V} X_{s_{\text{core}}, v', t} \le 1 \quad \forall g \in c, \forall t \in T$$

---

## 5. Dynamic HOD Constraint Encoders

1. **Contiguous Block Rule** (`CONTIGUOUS_BLOCK`, duration $K$):
   Enforces consecutive periods on the identical day in the identical room:
   $$X_{s, v, (d, p)} = 1 \implies X_{s', v, (d, p+1)} = 1$$
2. **Temporal Blackout** (`TEMPORAL_BLACKOUT`, day $d^*$):
   Forces all decision variables on day $d^*$ to zero:
   $$\sum_{v \in V} \sum_{p} X_{s, v, (d^*, p)} = 0$$
3. **Weekly Quota** (`WEEKLY_QUOTA`, count $Q$):
   $$\sum_{v \in V} \sum_{t \in T} X_{s, v, t} = Q$$
4. **Daily Dispersion Bound** (`DAILY_DISPERSION`, max $M$ per day):
   $$\sum_{s \in S_{\text{course}}} \sum_{v \in V} \sum_{p} X_{s, v, (d, p)} \le M \quad \forall d \in D$$

---

## 6. Minimal Unsatisfiable Subset (MUS) Diagnostic Engine

When contradictory constraints make a timetable mathematically impossible (e.g. 38 hours of courses assigned to a 35-hour week, or an educator capped at 10 hours assigned to 14 hours), standard solvers return a silent `INFEASIBLE` exit code.

ChronosAI implements an automated **MUS Extractor**:
1. Every dynamic constraint and boundary rule is registered with a unique Boolean assumption literal $a_i \in \{0, 1\}$.
2. The CP-SAT solver is invoked with `model.Add(...).OnlyEnforceIf(a_i)`.
3. If `Solve()` returns `INFEASIBLE`, the worker invokes `solver.SufficientAssumptionsForInfeasibility()`.
4. The isolated literals represent the minimal core of irreconcilable rules.
5. The worker maps the literal IDs back to human-readable entity names and formats a clear diagnostic report:
   ```json
   {
     "status": "INFEASIBLE",
     "musExplanation": "Conflict between Educator Workload Cap and Course Allocation: Prof. A. Rao has maxHoursPerWeek=14, but total assigned offerings (CS301: 4 hrs, CS304: 4 hrs, CS391: 4 hrs, CS393: 4 hrs) require 16 hours.",
     "conflictingRuleIds": ["rule-hod-max-workload-emp101", "offering-cs393-alloc"]
   }
   ```
