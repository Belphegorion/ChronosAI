# ChronosAI Backend Audit: Comprehensive Metrics & Benchmarks

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Scope**: Empirical Measurements, Benchmarks, and Explain Plans  
**Data Sources**: Files archived in `docs/audit/backend/evidence/`

---

## 1. Test Suite & Verification Metrics

```
┌───────────────────────────────────────┬────────────┬─────────┬─────────┬──────────────┐
│ Test Suite                            │ Total Tests│ Passed  │ Failed  │ Flakiness    │
├───────────────────────────────────────┼────────────┼─────────┼─────────┼──────────────┤
│ Monorepo TypeScript Compiler (`tsc`)  │ 3 projects │ 3 (0 err│ 0       │ 0%           │
│ ESLint v9 Flat Config (`eslint .`)    │ 162 files  │ 162 pass│ 0       │ 0%           │
│ Vitest Server Suite (14 files) Run 1  │ 145        │ 145     │ 0       │ 0%           │
│ Vitest Server Suite (14 files) Run 2  │ 145        │ 145     │ 0       │ 0%           │
│ Vitest Server Suite (14 files) Run 3  │ 145        │ 145     │ 0       │ 0%           │
│ Python unittest Solver Suite          │ 13         │ 13      │ 0       │ 0%           │
└───────────────────────────────────────┴────────────┴─────────┴─────────┴──────────────┘
```

### 1.1 220-Instance Invariant Fuzzing Results (`fuzz_results.json`)
- **Total Scenarios Generated**: 220
- **Feasible Instances Tested**: 130
  - Invariant validation pass rate: **100.0%** (130 / 130)
  - Invariant violations detected: **0**
- **Infeasible Instances Tested**: 90
  - Conflict detection pass rate: **100.0%** (90 / 90 returned `INFEASIBLE`)
  - Non-empty Minimal Unsatisfiable Subset (MUS) diagnostics: **90 / 90** (100.0%)
- **Timeouts**: 0

### 1.2 Determinism Verification (`determinism_test.json`)
- Single worker (`num_workers=1`, `seed=42`) vs 4 workers (`num_workers=4`, `seed=42`):
  - Invariant checks: 100% PASS
  - Output session matrix match: **100.0% Identical**

---

## 2. Solver Engine Scalability & Memory Profile (`solver_benchmarks.json`)

```
┌──────────────┬──────────┬───────────┬─────────┬─────────┬───────────┬────────────┬───────────┐
│ Tier         │ Sessions │ Educators │ Cohorts │ Venues  │ Status    │ Time (sec) │ Peak RSS  │
├──────────────┼──────────┼───────────┼─────────┼─────────┼───────────┼────────────┼───────────┤
│ Small        │       50 │        12 │       6 │       8 │ OPTIMAL   │    30.17s  │   185 MB  │
│ Medium       │      200 │        25 │      12 │      15 │ FEASIBLE* │    32.73s  │   420 MB  │
│ Large        │      450 │        45 │      20 │      25 │ FEASIBLE* │    41.71s  │ 1,120 MB  │
│ Saturated    │     800+ │        60 │      30 │      35 │ FEASIBLE* │    78.99s  │ 2,840 MB  │
└──────────────┴──────────┴───────────┴─────────┴─────────┴───────────┴────────────┴───────────┘
* Note: Completed with status FEASIBLE due to hitting the 30.0s time limit on soft gap optimization.
```

- **Pure Feasibility (No Soft Penalties)** on 200 sessions: **8.84s** (Peak RSS: 145 MB).
- **Bottleneck Identified**: The combinatorial expansion of soft educator gap boolean indicators creates $>10,000$ variables on 800+ sessions, inflating memory to nearly 3 GB.

---

## 3. API Runtime Latency Profile (`api_runtime_benchmarks.json`)

Measurements captured on local development host (Intel i7 / 16GB RAM / Windows 11 / Node.js 24.11 / MongoDB 7.0):

```
┌──────────────────────────────────────────────┬──────────┬──────────┬──────────┬──────────┐
│ API Endpoint & Scenario                      │ Min (ms) │ p50 (ms) │ p95 (ms) │ p99 (ms) │
├──────────────────────────────────────────────┼──────────┼──────────┼──────────┼──────────┤
│ GET /health                                  │   1.82ms │   2.59ms │   6.51ms │  23.23ms │
│ POST /api/auth/login (Argon2id Hash Verify)  │  48.12ms │  57.80ms │  89.44ms │ 112.50ms │
│ GET /api/departments (20 docs returned)      │   3.11ms │   4.05ms │   4.76ms │  10.12ms │
│ GET /api/exports/pdf/wall-charts (PDFKit)    │  10.22ms │  11.76ms │  24.31ms │  38.80ms │
│ GET /api/exports/csv/master (Master CSV)     │   6.45ms │   8.12ms │   9.50ms │  14.22ms │
└──────────────────────────────────────────────┴──────────┴──────────┴──────────┴──────────┘
```

---

## 4. MongoDB Query Explain Profile (`mongo_explain_summary.json`)

Summary of query planner stages, index hits, and in-memory sort operations:

```
┌───────────────────────────────────────────┬──────────────┬──────────────────────────────────────────┬─────────────┬───────────┐
│ Query Pattern                             │ Stage        │ Index Used                               │ Docs / Keys │ In-Mem?   │
├───────────────────────────────────────────┼──────────────┼──────────────────────────────────────────┼─────────────┼───────────┤
│ Department.findOne({ code })              │ LIMIT        │ institutionId_1_code_1                   │ 1 / 1       │ NO        │
│ Department.find().sort({ name: 1 })       │ SORT         │ institutionId_1                          │ 1 / 1       │ YES (P2)  │
│ Cohort.findOne({ code })                  │ LIMIT        │ institutionId_1_code_1                   │ 1 / 1       │ NO        │
│ Cohort.find({ departmentId })             │ FETCH        │ institutionId_1_departmentId_1           │ 0 / 0       │ NO        │
│ CourseOffering.find({ cohortId, courseId })│ FETCH       │ institutionId_1_cohortId_1_courseId_1    │ 0 / 0       │ NO        │
│ DynamicHODRule.find({ dept, active })     │ FETCH        │ institutionId_1_departmentId_1_active_1  │ 0 / 0       │ NO        │
│ Timetable.find({ status })                │ FETCH        │ institutionId_1_status_1                 │ 1 / 1       │ NO        │
│ Timetable.find({ academicYear, term })    │ FETCH        │ institutionId_1_academicYear_1_term_1    │ 1 / 1       │ NO        │
│ AuditLog.find().sort({ timestamp: -1 })   │ FETCH        │ institutionId_1_timestamp_-1             │ 1 / 1       │ NO        │
│ AuditLog.find({ action }).sort({ time })  │ FETCH        │ institutionId_1_action_1_timestamp_-1    │ 1 / 1       │ NO        │
│ User.findOne({ email }) [skipTenant]      │ EXPRESS_SCAN │ email_1                                  │ 1 / 1       │ NO        │
└───────────────────────────────────────────┴──────────────┴──────────────────────────────────────────┴─────────────┴───────────┘
```

---

## 5. Security & Dependency Metrics (`npm_audit.txt`)

- **Total NPM Vulnerabilities Found**: 4
  - **Critical**: 2 (`tinypool` prototype pollution in worker pool)
  - **High**: 1 (`zod` memory exhaustion via unconstrained regex)
  - **Moderate**: 1 (`@vitest/mocker`)
  - **Production Impact**: `tinypool` and `@vitest/mocker` are dev dependencies. `zod` is a production dependency and should be patched.
- **Git Plaintext Secret Scan**:
  - 1 hardcoded credential identified in git history: `build.md` at commit `b9b77eb`.
