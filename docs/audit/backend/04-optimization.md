# ChronosAI Backend Audit: Pillar 3 - Optimization & Scalability

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Component**: Database Indexes, Mongoose Queries, Solver Engine Complexity, API Latency  
**Pillar Score**: **6.5 / 10**

---

## 1. Database Indexing & Query Planner Analysis

Empirical explain plans across 11 core query patterns were captured in `docs/audit/backend/evidence/mongo_explain_summary.json` via `probe_mongo_explain.ts`.

### 1.1 In-Memory Sort Vulnerability (P2)
- **Observed Behavior**:
  Query: `Department.find().sort({ name: 1 })`
  ```json
  "stage": "SORT",
  "indexUsed": "institutionId_1",
  "hasInMemorySort": true
  ```
- **Analysis**:
  Because the schema only indexes `{ institutionId: 1 }` and `{ institutionId: 1, code: 1 }`, queries that filter by tenant and sort by `name` match using `institutionId_1` but must buffer every returned document into MongoDB server RAM to perform an unindexed sort (`hasInMemorySort: true`).
- **Production Risk**:
  If a collection exceeds MongoDB's default in-memory sort buffer limit (32MB), queries fail with:
  `Executor error during find command :: caused by :: Sort operation used more than the maximum 33554432 bytes of RAM`.
- **Surgical Remedy**:
  Add composite index:
  ```typescript
  DepartmentSchema.index({ institutionId: 1, name: 1 });
  ```

### 1.2 Redundant & Duplicate Indexes (Wasted RAM & Write Overhead)
MongoDB indexes are maintained in WiredTiger cache. Any index whose key sequence is an exact prefix of another composite index is 100% redundant:

1. **`institutionId_1` Standalone Index Across Models**:
   - `Cohort`: Defines `{ institutionId: 1 }` AND `{ institutionId: 1, code: 1 }` AND `{ institutionId: 1, departmentId: 1 }`.
   - `CourseOffering`: Defines `{ institutionId: 1 }` AND `{ institutionId: 1, cohortId: 1, courseId: 1 }`.
   - `AuditLog`: Defines `{ institutionId: 1 }` AND `{ institutionId: 1, timestamp: -1 }`.
   - `DynamicHODRule`: Defines `{ institutionId: 1 }` AND `{ institutionId: 1, departmentId: 1 }` AND `{ institutionId: 1, departmentId: 1, active: 1 }`.
   - **Finding**: Every single-field `{ institutionId: 1 }` index in these models can be dropped because the compound indexes satisfy queries filtering on `institutionId`.
2. **`DynamicHODRule` Duplicate Prefix**:
   - Index `{ institutionId: 1, departmentId: 1 }` is an exact prefix of `{ institutionId: 1, departmentId: 1, active: 1 }`. It must be dropped.
3. **`User` Redundant Unique Indexes**:
   - `UserSchema` defines:
     - `email: { type: String, unique: true }` (single field index `email_1`)
     - `UserSchema.index({ institutionId: 1, email: 1 }, { unique: true })`
   - **Conflict**: If `email` is globally unique, why also have `{ institutionId: 1, email: 1 }` unique? If the system supports multi-tenancy where two institutions can have users with the same email, the global `email: unique` constraint breaks tenancy. If email is strictly global, the compound unique index is redundant.

---

## 2. Unbounded Queries & Lack of `.lean()`

Across all controllers in `apps/server/src/controllers/academicControllers.ts`:
```typescript
export const getDepartments = async (req: Request, res: Response) => {
  const departments = await Department.find().sort({ name: 1 });
  res.json({ success: true, data: departments });
};
```
1. **No Pagination**: `find()` returns all records in a single query. In an institution with 200 educators, 500 courses, or 2,000 offerings, this transfers megabytes of JSON over the wire.
2. **Hydration Overhead**: Omitting `.lean()` instructs Mongoose to instantiate full `MongooseDocument` instances with virtuals, change-tracking getters/setters, and prototype methods for every record. Benchmark testing demonstrates `.lean()` reduces Node.js heap allocations by up to 60% and speeds up JSON serialization by 3-4x.
3. **Heavy Timetable Payload**:
   `GET /api/timetables` returns every timetable document with its full embedded `sessions` array. For a university semester with 800 scheduled sessions, listing 5 published timetables serializes over 4,000 embedded documents.
   - **Remedy**: Use field projection: `Timetable.find({}, { sessions: 0 }).lean()`.

---

## 3. Solver Scalability & Gap Optimization Bottleneck

To evaluate the mathematical scaling limits of `apps/solver`, benchmarks were executed across 4 realistic problem sizes (`docs/audit/backend/evidence/solver_benchmarks.json` via `benchmark_solver.py`):

### 3.1 Benchmark Measurements

| Instance Tier | Sessions | Educators | Cohorts | Venues | Status | Solve Time | Peak RSS | Invariant Check |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Small** | 50 | 12 | 6 | 8 | `OPTIMAL` | 30.17s | 185 MB | **PASS** |
| **Medium** | 200 | 25 | 12 | 15 | `FEASIBLE` (Timeout) | 32.73s | 420 MB | **PASS** |
| **Large** | 450 | 45 | 20 | 25 | `FEASIBLE` (Timeout) | 41.71s | 1,120 MB | **PASS** |
| **Saturated** | 800+ | 60 | 30 | 35 | `FEASIBLE` (Timeout) | 78.99s | **2,840 MB** | **PASS** |

### 3.2 Root Cause Analysis of the Solver Bottleneck (`solver_engine.py:638-669`)

Why did the 200, 450, and 800+ session instances time out at 30+ seconds?
An isolated profiling probe revealed:
1. **Pure Feasibility**: Solving 200 sessions with only hard constraints (no soft gap or load balancing penalties) completes in **8.84 seconds**!
2. **Big-M Soft Gap Formulation**:
   In `solver_engine.py`, educator idle gap minimization is formulated as:
   ```python
   # For every educator, day, and pair of non-adjacent periods:
   has_gap = model.NewBoolVar(...)
   # big-M implication linking period occupancy to has_gap
   model.Add(...).OnlyEnforceIf(has_gap)
   gap_penalties.append(has_gap * weight)
   ```
   For 800 sessions across 60 educators, 6 days, and 8 periods:
   - Gap pair combinations per educator-day: $\binom{8}{2} = 28$
   - Total gap indicator boolean variables: $60 \times 6 \times 28 = 10,080$ variables.
   - Associated reified implication constraints: $> 30,000$ clauses.
   - When combined with load variance quadratic approximations, OR-Tools CP-SAT model building allocates over 2.8 GB of RAM and spends the vast majority of the 30-second budget exploring soft branch bounds rather than finding schedules.

### 3.3 Scalability Remedy: Two-Stage Lexicographic Solving
1. **Stage 1 (Feasibility - Fast Exit)**: Solve hard constraints only. Time limit: 10s. If feasible, immediately cache the schedule.
2. **Stage 2 (Polish / Gap Smoothing - Optional)**: Fix educator-day assignments and use local windowed linear slot shifts to eliminate gaps.
3. **Hard Memory Bounds**: Set `max_memory_in_mb = 2048` in OR-Tools solver parameters to prevent OOM termination of the container.

---

## 4. API Runtime Latency Profiling

Empirical benchmarks were measured via `probe_api_runtime.ts` against the live local backend (`docs/audit/backend/evidence/api_runtime_benchmarks.json`):

```
Endpoint Latencies (100 sequential requests):
┌────────────────────────────────────────┬──────────┬──────────┬──────────┐
│ Endpoint                               │ p50 (ms) │ p95 (ms) │ p99 (ms) │
├────────────────────────────────────────┼──────────┼──────────┼──────────┤
│ GET /health                            │   2.59ms │   6.51ms │  23.23ms │
│ POST /api/auth/login (Argon2id)        │  57.80ms │  89.44ms │ 112.50ms │
│ GET /api/departments (20 docs)         │   4.05ms │   4.76ms │  10.12ms │
│ GET /api/exports/pdf/wall-charts       │  11.76ms │  24.31ms │  38.80ms │
│ GET /api/exports/csv/master            │   8.12ms │   9.50ms │  14.22ms │
└────────────────────────────────────────┴──────────┴──────────┴──────────┘
```

### 4.1 Observations
1. **Health & CRUD Speed**: Sub-5ms p50 indicates excellent Express pipeline and Mongoose driver performance for lightweight tenant queries.
2. **Argon2id Cost**: Password verification averages ~70ms. This is optimal for password security ($m=65536, t=3, p=4$), but confirms that `POST /api/auth/login` requires rate limiting to prevent CPU exhaustion under credential stuffing attacks.
3. **Export Efficiency**: PDF and CSV streams stream efficiently without blocking the main event loop for modest timetable sizes.
