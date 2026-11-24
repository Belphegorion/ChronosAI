# ChronosAI Backend Audit: Executive Summary

**Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Scope**: Backend Monorepo (`apps/server`, `apps/solver`, `packages/shared-types`, Docker & Configs)  
**Overall Verdict**: **CONDITIONAL NO-GO** (Production deployment blocked until P0/P1 security and lifecycle remediation).

---

## 1. Scorecard Across Five Pillars

| Pillar | Score (/10) | Rating | Key Highlights & Primary Blockers |
| :--- | :---: | :---: | :--- |
| **1. Working** | **8.5** | Good | Monorepo builds cleanly (`tsc --noEmit`), ESLint passes, 145/145 Vitest tests pass with 0% flakiness over 3 runs. Clean shutdown hooks. Minor gap: Docker Compose includes phantom Redis; email service not wired. |
| **2. Functionality** | **8.0** | Strong | Core timetabling engine is mathematically sound. 220-instance fuzzing suite achieved 100% invariant validity on feasible cases and 100% MUS root-cause extraction on infeasible cases. Disruption repair & HOD compiler work accurately. |
| **3. Optimization** | **6.5** | Needs Work | Missing composite index on `{ institutionId: 1, name: 1 }` causes in-memory MongoDB sorts. Standalone redundant indexes waste memory. Solver gap minimization triggers 2.8GB RAM spike and timeouts on $\ge 200$ sessions. Unbounded `.find()` lists lack pagination. |
| **4. Security** | **7.0** | Vulnerable | Hardcoded production fallback secrets in `docker-compose.prod.yml`; plaintext JWT secret committed in git history (`build.md`); `refreshToken` cookie path mismatch prevents session revocation on logout; CSV export lacks formula injection defense. Strong multi-tenant query scoping via `AsyncLocalStorage`. |
| **5. Production Readiness** | **6.0** | Incomplete | Solver container runs as `root` without CPU/memory limits. Server calls solver synchronously over HTTP without BullMQ/Celery queue. No production email delivery. Docker Compose relies on local single-node MongoDB without replica set for multi-document transactions. |

**Overall Weighted Average**: **7.2 / 10**

---

## 2. Top 10 High-Priority Issues

| ID | Priority | Category | Component | Issue Description | File & Line |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **SEC-01** | **P0** | Security | Config | Hardcoded fallback JWT secrets in production Compose: `JWT_ACCESS_SECRET=${JWT_ACCESS_SECRET:-prod_access_secret_chronosai_32_chars_min}`. If unconfigured, secrets default to public string. | `docker-compose.prod.yml:63-64` |
| **SEC-02** | **P0** | Security | Git History | Plaintext secret `JWT_SECRET=super_secret_chronos_key_2026` committed in repository documentation. | `build.md:343` (commit `b9b77eb`) |
| **SEC-03** | **P1** | Security | Server Auth | `refreshToken` cookie set with `Path=/api/auth/refresh`. When calling `POST /api/auth/logout`, browser does not send the cookie; database token document is never revoked. | `apps/server/src/utils/crypto.ts:70-76`, `apps/server/src/controllers/authController.ts:444-463` |
| **SEC-04** | **P1** | Security | Server Export | CSV export escapes double quotes but does not sanitize spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`), enabling Formula Injection / CSV Injection. | `apps/server/src/controllers/exportController.ts:82-85` |
| **DAT-01** | **P1** | Integrity | Data Models | Absence of pre-delete referential integrity checks or cascade guards. Deleting an `Educator`, `Cohort`, or `Venue` leaves orphaned IDs in active offerings and published timetables. | `apps/server/src/controllers/academicController.ts` |
| **OPT-01** | **P1** | Optimization | Solver Engine | Solver gap minimization introduces $O(\|E\| \times \|D\| \times \|P\|)$ big-M implication variables, causing timeout (>30s) and memory spike to 879.6 MB RSS on $\ge 200$ sessions. | `apps/solver/solver_engine.py:638-669` |
| **OPT-02** | **P2** | Optimization | Database Indexing| Missing compound index `{ institutionId: 1, name: 1 }` on `Department` forces MongoDB into an in-memory `SORT` stage. Standalone `institutionId_1` index is redundant alongside compound prefix indexes. | `apps/server/src/models/Department.ts:31`, `docs/audit/backend/evidence/mongo_explain_summary.json` |
| **OPT-03** | **P2** | Optimization | API Design | Unbounded collection reads (`find()` without pagination or `.lean()`) across all academic master tables. Timetable list returns heavy embedded session payloads. | `apps/server/src/controllers/academicController.ts`, `apps/server/src/controllers/timetableController.ts` |
| **OPS-01** | **P1** | Operations | Architecture | Python solver is invoked via synchronous blocking HTTP (`fetch`, 40s timeout) without an asynchronous job queue (BullMQ/Celery). Solver spikes tie up Express connections. | `apps/server/src/solver/timetableSolverAdapter.ts:63` |
| **OPS-02** | **P2** | Operations | Container | Python solver container runs as root user (`USER root`) with no CPU/memory constraints defined in Compose, risking node exhaustion under intensive solver runs. | `apps/solver/Dockerfile:1-25`, `docker-compose.yml:25-35` |

---

## 3. What is Genuinely Solid & Commendable

Before addressing defects, the audit recognized several exemplary architectural patterns already implemented in ChronosAI:

1. **CP-SAT Constraint Programming Correctness**:
   - The OR-Tools CP-SAT formulation enforces 9 core domain invariants with mathematical precision: zero educator overlaps, zero venue double-bookings, zero cohort conflicts, weekly frequency matching, consecutive lab block packing, and educator daily max limits.
   - 220 randomized fuzzing instances verified zero invariant violations, and all 90 infeasible cases returned exact Minimal Unsatisfiable Subset (MUS) conflict diagnostics.
2. **Tenant Scoping Discipline**:
   - Multi-tenant data segregation is implemented using Node's `AsyncLocalStorage` via `TenantContext`. Mongoose `pre('find')`, `pre('findOne')`, and `pre('save')` hooks automatically inject `institutionId`, preventing cross-tenant leakage across standard queries.
3. **Argon2id Password Hashing**:
   - Modern, high-entropy password hashing using `argon2id` ($m=65536, t=3, p=4$) rather than legacy bcrypt.
4. **Clean TypeScript Domain Contracts**:
   - Shared types (`@chronosai/shared-types`) ensure compile-time synchronization between server DTOs, solver payloads, and client responses.
5. **Zero Flakiness in Unit Suite**:
   - Vitest test suite (145 tests across 14 test suites) ran 3 consecutive times with 100% pass rate, zero skipped tests, and zero `.only` regressions.

---

## 4. Production Go / No-Go Decision Matrix

| Dimension | Status | Pre-requisite Fixes for Green Light |
| :--- | :---: | :--- |
| **Security & Secrets** | **RED** | 1. Remove fallback default secrets in `docker-compose.prod.yml`.<br>2. Invalidate and rotate any keys matching committed `JWT_SECRET`.<br>3. Fix cookie path to `/api/auth` so logout revokes tokens in DB.<br>4. Sanitize CSV export against formula injection triggers (`'`, prefix escaping). |
| **Data Integrity** | **AMBER** | 1. Add pre-delete referential integrity checks preventing deletion of assigned educators/venues/cohorts. |
| **Scalability & Solver** | **AMBER** | 1. Implement two-stage solver strategy (fast feasibility first, optional gap optimization).<br>2. Migrate solver trigger from synchronous HTTP to BullMQ background queue with SSE progress. |
| **Database & Indexes** | **AMBER** | 1. Add `{ institutionId: 1, name: 1 }` index to eliminate in-memory sorts.<br>2. Drop redundant single-field `institutionId_1` indexes.<br>3. Add pagination (`limit`, `skip`) and `.lean()` to list endpoints. |
| **Operations & Infra** | **AMBER** | 1. Add non-root `chronos` user to solver Dockerfile.<br>2. Configure Docker Compose memory limits (`mem_limit: 4g`).<br>3. Initialize MongoDB as a single-node replica set to support multi-document transactions in production. |

**Final Recommendation**: **DO NOT DEPLOY TO PRODUCTION** until Fix Batches 1 (Critical Security) and 2 (Data Integrity & Solver Stability) are applied.
