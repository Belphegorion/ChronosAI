# ChronosAI Optimization & Hardening Log

Every change made after Phase 0 sign-off must be recorded here with an exact **before** and **after** measurement (latency, query count/plan, memory, solve time, or test score). Zero claims without numbers.

Full discovery, architecture, Mermaid ERD, 99-endpoint latency breakdown, `EXPLAIN (executionStats)` plans, and 16 severity-ranked findings live in [AUDIT.md](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/docs/AUDIT.md).

---

## Phase 0 Baseline Snapshot (Commit `8bdeb4c`)

### 1. Build, Test, Lint & Security Baseline
- `npm run typecheck`: `exit 0` (`0` errors across `@chronosai/shared-types`, `@chronosai/server`, `@chronosai/client`).
- `npm run lint`: `exit 1` (`14` problems: `1` error `no-extra-boolean-cast` at `apps/client/src/pages/SettingsPage.tsx:258:24`; `13` `@typescript-eslint/no-unused-vars` warnings across `HODRuleAssistant.tsx:46`, `ai-constraint-pipeline.test.ts:40`, `manual-override-and-on-the-fly.test.ts:3`, `docs/audit/backend/evidence/probe_api_runtime.ts` [5], and `docs/audit/backend/evidence/probe_mongo_explain.ts` [5]).
- `npm run build`: `exit 0` (`shared-types`, `server` tsc, and `client` Vite `v6.4.6` building `2,252` modules in `7.38s`; chunk warning `dist/assets/index-CqQjE00b.js` at `889.21 kB`).
- `npm test`: `exit 0`, `359 / 359` passing (`shared-types`: `23/23` in `806ms`; `client`: `147/147` in `22.64s`; `server`: `174/174` in `19.21s`; `solver`: `15/15` in `29.236s`).
- `npm audit --omit=dev --json`: `4` production vulnerabilities (`2` critical: `tinypool`, `vitest`; `1` high: `zod`; `1` moderate: `@vitest/mocker`), driven by dev/test packages placed inside root `package.json` `"dependencies"`.

### 2. Solver Baseline (`timeLimitSeconds=30`, `searchWorkers=4`, `randomSeed=42`)

Measured in-process with `solver_engine.py` (`soft=True` and `soft=False` ablation) plus live Express -> `:8000` HTTP solve probes:

| Tier | Scale (`cohorts / edu / ven / off / units / hrs`) | Vars / Constraints / Assumptions | `soft=True` Status (Solve / Wall ms) | `soft=False` Ablation (Solve / Wall ms) | Scheduled / Objective | Memory (RSS MB / Peak WSet MB) |
| --- | --- | --- | --- | --- | --- | --- |
| Small | `4 / 10 / 9 / 32 / 76 / 84` | `15,246` / `32,911` / `92` | `FEASIBLE` (`30,485.66` / `30,562.75`) | `OPTIMAL` (`9,435.63` / `9,513.99`) | `76` / `2,640.0` (`0.0` soft=False) | `92.76 -> 103.79` / `182.73` |
| Realistic College | `10 / 24 / 18 / 80 / 190 / 210` | `75,284` / `159,454` / `224` | `TIMEOUT` (`40,669.23` / `40,731.26`) | `TIMEOUT` (`35,407.87` / `35,480.91`) | `0` / `0.0` | `103.82 -> 210.20` / `426.75` |
| Large Stress | `24 / 54 / 40 / 192 / 456 / 504` | `476,250` / `994,930` / `516` | `TIMEOUT` (`99,195.07` / `99,703.60`) | `TIMEOUT` (`64,429.72` / `64,903.56`) | `0` / `0.0` | `210.20 -> 900.93` / `2,256.68` |

Live Express (`POST /api/timetables/solve` -> `:8000`):
- Clean 4-cohort feasible (`52` sessions): `HTTP 201` in `31,576.18 ms` / `31,578.75 ms`.
- `SISTec-R` (`seedSistecShowcase`, `60` sessions): `HTTP 201` in `32,002.30 ms`.
- `POST /api/demo/seed` followed by `POST /api/timetables/solve`: `HTTP 422 INFEASIBLE` in `69.04 ms` (`27.85 ms` / `28.86 ms` warm) due to 35-40 seat labs pinned to 60-64 seat cohorts without `studentGroupId`.

Key bottleneck diagnosis: timeouts at `realistic_college` and `large_stress` are NOT solved by dropping the soft objective alone (`soft=False` still hits `TIMEOUT` with `0` sessions at `35.41s` and `64.43s`), because naive `NewBoolVar` binary allocation (`476,250` vars, `994,930` constraints) plus Python `CpModel` assembly time (`~60s` overhead on `large_stress` pushing peak working set to `2.26 GB`) dominate before CP-SAT finds a first feasible integer assignment.

### 3. Endpoint & Query Baseline Summary (`chronosai_phase0_verify`, 96 Express + 3 Solver Endpoints)
- **Auth (Argon2id + JWT):** `signup` `138.83 ms` p50 (`143.78 ms` p95), `login` `145.43 / 148.15 ms`, `invite` `128.54 / 134.00 ms`, `reset-password` `123.05 / 130.81 ms`; session/token endpoints `me` `11.29 / 16.26 ms`, `users` `11.49 / 12.74 ms`, `forgot-password` `9.87 / 10.88 ms`, `refresh` `9.93 / 10.91 ms`, `verify-email` `8.22 / 8.69 ms`, `logout` `10.43 / 11.03 ms`.
- **Academic CRUD (GET/POST/PUT/DELETE across 8 resource families) & CSV Import:** individual endpoint p50 `6.98-17.87 ms` (`p95 8.06-21.04 ms`); `GET /api/import/templates` `7.13 / 11.34 ms`, `POST /api/import/csv` (`dryRun=true`) `20.74 / 27.86 ms`, `POST /api/import/csv` (`dryRun=false`) `20.71 / 25.80 ms`.
- **AI HOD Assistant (`POST /api/rules/ai-assist`):** deterministic fallback `16.75 ms` p50 (`18.10 ms` p95); live `GEMINI_API_KEY` probe failed in `454.89 ms` (`HTTP 403 PERMISSION_DENIED`: `"Your API key was reported as leaked"`) and silently fell back.
- **Timetables & Disruption:** `GET /api/timetables` `7.79 / 11.14 ms`, `GET /active` `12.23 / 14.72 ms`, `GET /:id` `11.00 / 12.28 ms`, `publish` `14.30 / 14.73 ms`, `disrupt (FACULTY_ABSENCE match)` `20.70 / 23.07 ms`, `disrupt (VENUE_UNAVAILABLE match)` `21.35 / 25.35 ms`, `override` `19.41 / 20.28 ms`, `on-the-fly-adjustments` `12.26 / 15.04 ms`, `revert` `20.35 / 20.40 ms`.
- **Exports, Demo & Solver HTTP:** `pdf/wall-charts` `59.58 / 137.04 ms`, `csv/master` `14.04 / 19.05 ms`, `csv/cohort` `14.25 / 16.07 ms`, `json` `14.49 / 16.56 ms`, `demo/seed` `220.54 ms`, `demo/purge` `233.34 ms`, `demo/cleanup` `10.84 / 11.23 ms`; `:8000` `GET /` `5.03 / 15.83 ms`, `GET /health` `3.17 / 16.06 ms`, direct `POST /solve` (`80u/80h`) `33,853.22 ms` wall (`solveTimeMs: 33,666.37 ms`, `FEASIBLE`).
- **MongoDB `EXPLAIN` & Index Overhead:** `Department.find().sort({name:1})`, `Program.find().sort({name:1})`, `Educator.find().sort({name:1})`, `Timetable.find().sort({createdAt:-1})`, and `Timetable.findOne({status:"PUBLISHED"}).sort(...)` perform blocking in-memory `SORT` after `IXSCAN`, while `chronosai_dev` (`3.53 MB` on disk, 16 collections) retains redundant `{ institutionId: 1 }` / `{ expiresAt: 1 }` indexes (e.g., `refreshtokens`: 7 indexes totaling `253,952` bytes vs `5,024` data bytes).
- **Reproduced Runtime / Correctness Defects in Phase 0 Probes:** concurrent `PATCH /api/timetables/:id/override` triggers unhandled `VersionError` `500` (`statusA:200, statusB:500`); unverified signup/invited admins cannot `publish` (`emailVerified:false, hasVerificationToken:false, publishStatus:403`); `PATCH /api/institution` persists invalid negative `timeConfig` and `<script>` logo SVGs (`200`); `DELETE /api/demo/purge` leaves `AuditLog` orphaned (`logsBeforePurge:1, logsAfterPurge:1`); `HOD` can target a foreign `departmentId` via `ai-assist` (`201`); CSV export writes unescaped formula payloads; and browser logout leaves refresh cookie/token active (`refreshCookiePath:"/api/auth/refresh", tokenStillUnrevokedAfterBrowserLogout:true`).

---

## Optimization Entries (Phases 1-9)

### Phase 1a & 1b: Schema Hardening, Normalization, GenerationRun History & Compound Indexes
- **Finding (Centralized Defaults & Concurrency Errors):** `timeConfig` fallback literals were duplicated across 8 server files, `TimetableSession` alias fields could diverge, Mongoose lacked schema validators on `Institution.timeConfig`, and `VersionError` fell through to HTTP `500` in [app.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/app.ts).
  - **Fix:** Exported single-source `DEFAULT_TIME_CONFIG` / `cloneDefaultTimeConfig()` in [timeConfig.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/packages/shared-types/src/timeConfig.ts), hardened Mongoose validators & bounds in [Institution.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/models/Institution.ts), enabled `optimisticConcurrency: true` + `pre('validate')` alias sync + soft-archival fields on [Timetable.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/models/Timetable.ts), and mapped `VersionError -> RFC 7807 409 Conflict`.
- **Finding (Reproducibility, Double-Booking Guard & Index Overhead):** Generation runs lacked immutable input/constraint snapshots, `Timetable.sessions` had no DB-level double-booking constraint, and 5 hot queries triggered in-memory `SORT` while redundant field-level `{ institutionId: 1 }` / `{ expiresAt: 1 }` / duplicate prefix indexes bloated storage.
  - **Fix:** Added [GenerationRun.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/models/GenerationRun.ts), [TimetableSlot.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/models/TimetableSlot.ts) (partial unique educator/venue/core-cohort indexes on `isOverridden: false` + bulk `insertMany` sync in [timetableSolverAdapter.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/solver/timetableSolverAdapter.ts) and [timetableController.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/controllers/timetableController.ts)), [SolverJob.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/models/SolverJob.ts), and [AIConstraintAudit.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/apps/server/src/models/AIConstraintAudit.ts). Dropped redundant standalone `institutionId` / `departmentId` / `cohortId` / `userId` / `timestamp` indexes and added compound sort indexes (`{ institutionId: 1, name: 1 }`, `{ institutionId: 1, createdAt: -1 }`, `{ institutionId: 1, status: 1, publishedAt: -1, version: -1, createdAt: -1 }`).
  - **Measured Impact ([probe-mongo-explain.ts](file:///c:/Users/atlas/OneDrive/%E3%83%89%E3%82%AD%E3%83%A5%E3%83%A1%E3%83%B3%E3%83%88/minor%20project/scripts/probe-mongo-explain.ts)):**
    - `Department.find().sort({ name: 1 })`: `SORT (22/22)` -> `FETCH` using `institutionId_1_name_1`, `hasInMemorySort: false` (`6` keys / `6` docs / `0 ms`).
    - `Program.find().sort({ name: 1 })`: `SORT` -> `FETCH` using `institutionId_1_name_1`, `hasInMemorySort: false` (`0 ms`).
    - `Educator.find().sort({ name: 1 })`: `SORT` -> `FETCH` using `institutionId_1_name_1`, `hasInMemorySort: false` (`1 ms`).
    - `Timetable.find().sort({ createdAt: -1 })`: `SORT` -> `FETCH` using `institutionId_1_createdAt_-1`, `hasInMemorySort: false` (`0 ms`).
    - `Timetable.findOne({ status: "PUBLISHED" }).sort({ publishedAt: -1, version: -1, createdAt: -1 })`: `SORT` -> `LIMIT` using `institutionId_1_status_1_publishedAt_-1_version_-1_createdAt_-1`, `hasInMemorySort: false` (`1` key / `1` doc / `1 ms`).
    - `RefreshToken` indexes reduced from `7` to `5`; original 16 collections consolidated to `71` indexes (with `19` new specialized indexes across the 4 new models = `90` total); `174 / 174` server tests and `typecheck` pass (`0` errors).
