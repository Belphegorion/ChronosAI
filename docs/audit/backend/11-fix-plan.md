# ChronosAI Backend Audit: Surgical Fix Plan

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Methodology**: Karpathy-Calibrated Surgical Batches (Minimal Diffs, Zero Overcomplication, Verifiable Acceptance Criteria)

---

## 1. Batch Execution Overview

```
┌─────────────────────────────────────────────────────────────┬──────────┬──────────────┐
│ PR Batch & Scope                                            │ Priority │ Risk Level   │
├─────────────────────────────────────────────────────────────┼──────────┼──────────────┤
│ PR 1: Critical Security, Secret Management & Cookie Fixes   │ P0 / P1  │ Very Low     │
│ PR 2: Referential Integrity Guards & Pre-Delete Checks       │ P1       │ Low          │
│ PR 3: MongoDB Index De-duplication & Query Optimization      │ P2       │ Low          │
│ PR 4: Solver Engine Memory Bounding & Non-Root Container    │ P1       │ Medium       │
│ PR 5: Operational Hardening, Rate Limiting & Replica Sets   │ P2       │ Medium       │
└─────────────────────────────────────────────────────────────┴──────────┴──────────────┘
```

---

## 2. Batch Details & Acceptance Criteria

### PR 1: Critical Security, Secret Management & Cookie Fixes (P0 / P1)
- **Goal**: Eliminate hardcoded production fallback secrets, fix broken logout session invalidation, and close CSV formula injection.
- **Touched Files**:
  1. `docker-compose.prod.yml`
  2. `build.md`
  3. `apps/server/src/utils/crypto.ts`
  4. `apps/server/src/controllers/exportController.ts`
- **Surgical Changes**:
  - `docker-compose.prod.yml`: Replace `${JWT_ACCESS_SECRET:-prod_...}` with `${JWT_ACCESS_SECRET:?JWT_ACCESS_SECRET is required}`.
  - `build.md`: Redact committed `JWT_SECRET=super_secret_chronos_key_2026` to refer to `.env.example`.
  - `apps/server/src/utils/crypto.ts`: Change `path: '/api/auth/refresh'` to `path: '/api/auth'`.
  - `apps/server/src/controllers/exportController.ts`: Prepend `'` to fields matching `/^[=+\-@\t\r]/`.
- **Regression Risk**: Very Low. Existing authenticated flows continue working; logout cookie is now sent properly.
- **Acceptance Criteria**:
  1. `POST /api/auth/logout` successfully extracts `refreshToken` cookie and removes document from `RefreshToken` collection.
  2. Running `docker compose -f docker-compose.prod.yml config` without `JWT_ACCESS_SECRET` halts with descriptive exit error.
  3. Master CSV export with `=CMD|' /C calc'!A0` produces `'=CMD|' /C calc'!A0`.
  4. `npm test` passes 145/145.

---

### PR 2: Referential Integrity Guards & Pre-Delete Checks (P1)
- **Goal**: Prevent deletion of `Educator`, `Cohort`, `Venue`, or `Department` if actively referenced by courses, offerings, or published timetables.
- **Touched Files**:
  1. `apps/server/src/controllers/academicController.ts`
  2. `apps/server/src/tests/academic.test.ts`
- **Surgical Changes**:
  - In `deleteEducator`: Query `CourseOffering.countDocuments({ educatorId: id })`. If $>0$, return `409 Conflict`.
  - In `deleteCohort`: Query `CourseOffering.countDocuments({ cohortId: id })`. If $>0$, return `409 Conflict`.
  - In `deleteVenue`: Query `CourseOffering.countDocuments({ venueId: id })`. If $>0$, return `409 Conflict`.
  - In `deleteDepartment`: Query `Cohort.countDocuments({ departmentId: id })` and `Course.countDocuments({ departmentId: id })`. If $>0$, return `409 Conflict`.
- **Regression Risk**: Low. Ensures API consumers receive clean `409 Conflict` instead of silently corrupting timetable data.
- **Acceptance Criteria**:
  1. Automated Vitest tests assert `DELETE /api/educators/:id` returns `409` when assigned to an offering.
  2. Deleting an unassigned educator returns `200 OK`.

---

### PR 3: MongoDB Index De-duplication & Query Optimization (P2)
- **Goal**: Eliminate in-memory sorts, drop redundant index prefixes, and lighten list endpoint payloads.
- **Touched Files**:
  1. `apps/server/src/models/Department.ts`
  2. `apps/server/src/models/Cohort.ts`
  3. `apps/server/src/models/CourseOffering.ts`
  4. `apps/server/src/models/DynamicHODRule.ts`
  5. `apps/server/src/models/AuditLog.ts`
  6. `apps/server/src/controllers/academicController.ts`
  7. `apps/server/src/controllers/timetableController.ts`
- **Surgical Changes**:
  - Add `{ institutionId: 1, name: 1 }` index to `Department`. Drop standalone `{ institutionId: 1 }`.
  - Drop standalone `{ institutionId: 1 }` in `Cohort`, `CourseOffering`, `DynamicHODRule`, `AuditLog`.
  - Drop redundant prefix `{ institutionId: 1, departmentId: 1 }` in `DynamicHODRule`.
  - Append `.lean()` to all read-only find queries in `academicControllers.ts`.
  - Add `{ sessions: 0 }` projection to `GET /api/timetables` list endpoint.
- **Regression Risk**: Low. Indexes are drop-in compatible.
- **Acceptance Criteria**:
  1. Re-running `probe_mongo_explain.ts` shows `Department.find().sort({ name: 1 })` uses index `institutionId_1_name_1` with `hasInMemorySort: false`.
  2. Total index count across models reduced by 6 redundant indexes.

---

### PR 4: Solver Engine Memory Bounding & Non-Root Container (P1)
- **Goal**: Prevent 2.8GB memory spikes on large timetable instances, enforce worker memory limits, and eliminate root execution in solver container.
- **Touched Files**:
  1. `apps/solver/solver_engine.py`
  2. `apps/solver/Dockerfile`
  3. `docker-compose.yml`
  4. `docker-compose.prod.yml`
- **Surgical Changes**:
  - In `solver_engine.py`: Add `parameters.max_memory_in_mb = 2048.0` and decouple hard feasibility (solve within 10s) from soft gap expansion.
  - In `apps/solver/Dockerfile`: Add `useradd -m -u 10001 chronos` and `USER chronos`.
  - In `docker-compose*.yml`: Define memory limit `4096M` and CPU limit `4.0` under `solver` service.
- **Regression Risk**: Medium. Must verify solver still outputs valid schedules on all 9 invariants.
- **Acceptance Criteria**:
  1. 800-session benchmark peak RSS remains bounded below 2,048 MB.
  2. `docker run` on solver container runs under UID 10001 (`whoami` returns `chronos`).
  3. `fuzz_runner.py` passes 130/130 feasible checks.

---

### PR 5: Operational Hardening, Rate Limiting & Replica Set (P2)
- **Goal**: Guard Argon2id authentication and solver triggers against DoS attacks, and configure single-node replica set for Mongoose transactions.
- **Touched Files**:
  1. `apps/server/src/app.ts`
  2. `apps/server/package.json`
  3. `docker-compose.yml`
  4. `docker-compose.prod.yml`
- **Surgical Changes**:
  - Add `express-rate-limit` to `POST /api/auth/login` (10 requests per 15 min per IP) and `POST /api/timetables/generate` (2 per min per tenant).
  - Update `mongodb` service in `docker-compose.yml` to launch with `--replSet rs0` and run an automated `rs.initiate()` healthcheck.
  - Remove dead `GEMINI_API_KEY` from `env.ts`.
- **Regression Risk**: Medium. Ensure rate limiting does not interfere with automated test runners (bypass when `NODE_ENV === 'test'`).
- **Acceptance Criteria**:
  1. Rapid sequential calls to `POST /api/auth/login` (>10) return `429 Too Many Requests`.
  2. MongoDB replica set is initialized and supports multi-document transactions.
