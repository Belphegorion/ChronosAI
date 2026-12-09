# ChronosAI — Full Backend Audit & Test Campaign Report

> **Audit Status:** Phases 0–9 Complete (All 18 Findings Remediated & Verified).  
> **Post-Fix Verification:** Re-executed full Vitest (`shared-types`, `server`, `client`, `mobile`), Python solver `unittest`, live MongoDB + Docker solver `audit/` campaign, Docker production builds, migrations (`0001`–`0008`), and production `npm audit`. See **Section 10** below.

---

## 1. Executive Summary

ChronosAI's backend (`Node.js` + `Express` + `TypeScript` + `MongoDB` + `Redis` + `Python/FastAPI OR-Tools` solver) demonstrates solid foundational controls in **tenant context scoping** (`TenantContext` via `AsyncLocalStorage` and `tenantScopingPlugin`), **Argon2id password hashing**, **refresh-token hashing & reuse revocation**, **RFC 7807 error formatting**, **CSP/Helmet headers**, **atomic single-use password-reset token consumption**, **XXE/formula-injection defense in CSV/XLSX imports**, **anti-self-approval checks**, **sensitive leave-reason privacy in notifications & ICS feeds**, and **0-violation OR-Tools constraint solving** (verified by an independent 0-indexed oracle on small and realistic workloads).

However, empirical execution against live MongoDB (`chronosai_audit`), Docker Compose services (`chronosai-mongo`, `chronosai-solver`, `chronosai-server`), and the HTTP layer uncovered **18 actionable findings** (**4 Critical**, **6 High**, **6 Medium**, **2 Low**):

| Severity | Count | Highlights |
| :--- | :---: | :--- |
| **Critical** | **4** | Concurrent leave overlap race (`[201, 201, 409, 409, 201]`), approve-vs-cancel race (`[200, 200]`) corrupting `LeaveBalance`, missing immutable ledger (`LeaveBalance` stores flat mutable counters only), and Blind/Fetching SSRF (`CWE-918`) via `Institution.logoUrl` executed during PDF exports |
| **High** | **6** | Stale 15m Access JWTs valid after password change & user suspension, `X-Forwarded-For` IP spoofing bypassing auth rate limiter, post-approval holidays failing to recalculate leave days/balances, non-cancellable active solver searches + primary spare-venue leak + unhandled rejection on DB loss in `solverJobService`, `exceljs` high-severity prod dependency vulnerability, and hardcoded production JWT fallback strings in `docker-compose.prod.yml` |
| **Medium** | **6** | Complete absence of `AppVersionPolicy`, `debugResetToken`/`debugInviteToken` leakage when `NODE_ENV !== 'production'`, `600/600` partial-index scan miss on `TimetableSlot_by_educator` + 28-query N+1 on `/teacher/me/bootstrap`, 143 undocumented `/api/v1/*` routes in OpenAPI + 12 missing `.env.example` vars, deterministic AI validator accepting contradictory rules + missing `CACHE` telemetry mode, and `1.01 GB` bloated server Docker image + `4000x4000` uncompressed image acceptance + no `psutil` memory reporting in solver |
| **Low** | **2** | Export endpoints requiring explicit `?timetableId` instead of defaulting to active published timetable; missing `.github/workflows` CI pipelines (`trivy`/`pip-audit`/automated test gate) and 3 direct `console.*` calls |

---

## 2. Phase 0: Inventory & Baseline Verification

### 2.1 Architecture, Route & Config Inventory (`audit/phase0_inventory.mjs`)
- **Express Router Surface (`audit/out/phase0_inventory.json`):** `393` total registered routes (`195` `/api/v1/*`, `195` unversioned `/api/*` aliases, `3` top-level routes: `GET /health`, `GET /account-deletion`, `GET /`).
- **OpenAPI Spec Drift (`apps/server/src/docs/openapi.ts`):** `buildOpenApiSpec('/api/v1')` documents **53** path+method operations; **143 live `/api/v1/*` endpoints are missing** from the OpenAPI spec, and 1 parameter path diverges (`GET /api/v1/calendar/feed/teacher/{token}.ics` vs Express `:tokenFile`).
- **Environment Schema vs `.env.example`:** `EnvConfigSchema` (`packages/shared-types/src/env.ts`) defines **24** variables; `.env.example` omits **12**: `LEAVE_STORAGE_PROVIDER`, `LEAVE_STORAGE_DIR`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `FCM_PROJECT_ID`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
- **External Dependencies & Background Workers:**
  - `chronosai-solver` (`FastAPI 0.139.0`, `ortools 9.15.6755`, `pydantic 2.13.4`, `uvicorn 0.49.0`) via HTTP JSON + async worker polling (`apps/server/src/services/solverJobService.ts`). `apps/solver/requirements.txt` pins minimum bounds with `>=` only (unpinned exact versions).
  - Gemini AI (`gemini-2.0-flash` in `aiConstraintService.ts`) behind deterministic fallback + `AIConstraintAudit`.
  - Push/Email (`notificationService.ts`, `LEAVE_STORAGE_DIR` local storage or S3).
  - `.github/workflows/`: **Not present** (`NO_GITHUB_WORKFLOWS`).

### 2.2 Clean Build, Typecheck, Lint, Migrations & Coverage Baseline
| Check | Command | Result | Timing / Metrics |
| :--- | :--- | :---: | :--- |
| **Workspace Build** | `npm run build` | **PASS (with Vite chunk warning)** | **`31,557 ms`** (`BUILD_MS=31557`); client bundle `dist/assets/index-*.js` at `1,190.33 kB` (>500 kB warning) |
| **TypeScript Check** | `npm run typecheck` | **PASS** | `TYPECHECK_EXIT=0` across `shared-types`, `server`, `client` |
| **ESLint (`eslint .`)** | `npm run lint` | **PASS (after cleaning 2 errors in `audit/`)** | `LINT_EXIT=0`; `0` errors in production code, `24` warnings (`apps/server/tests` `2`, `apps/server/coverage/block-navigation.js` `1`, `audit/` + `docs/audit/` `21`) |
| **Server Test Suite & V8 Coverage** | `npm run test --workspace=@chronosai/server -- --coverage` | **PASS** | **25/25 files**, **230/230 tests** in `131.60s`. Overall V8: **`74.78%` Stmts / `58.24%` Branch / `81.98%` Funcs / `74.78%` Lines**. Low-coverage hotspots: `notificationService.ts` (`18.35%`), `academicController.ts` (`35.23%`), `calendarCacheService.ts` (`35.91%`), `auditEngine.ts` (`61.23%`), `leaveRulesEngine.ts` (`67.77%`) |
| **Migrations (`0001`–`0006`)** | `migrate:up` & `migrate:down` on `chronosai_audit_empty` | **PASS** | Applied `0001`–`0006` (`344ms, 394ms, 3ms, 5ms, 7ms, 9ms`); re-run idempotent; `migrate:down` rolled back `0006` cleanly and re-applied |
| **npm Vulnerability Audit** | `npm audit --json` | **FAIL (Vulns Present)** | **`32` vulnerabilities** (`3` critical, `5` high, `24` moderate) across `1,435` packages, including direct prod **`exceljs`** (`high`, transitive `unzipper` + `fstream`) |

### 2.3 Seeded Audit Datasets (`audit/seed_datasets.ts`)
- **Realistic Tenant A (`AUDIT-A`):** `4` departments, `40` educators, `24` cohorts, `28` venues, `120` courses, `120` offerings, `120` slots, full academic year calendar events, `18` leave requests (`169 ms`).
- **10x Stress Tenant B (`AUDIT-B`):** `10` departments, `250` educators, `120` cohorts, `124` venues, `600` courses, `600` offerings, `600` slots, `107` calendar events, `200` leave requests (`347 ms`).

---

## 3. Master Findings Table

| ID | Area | Severity | Title | Evidence Source |
| :--- | :--- | :---: | :--- | :--- |
| **BE-01** | Leave / Concurrency | **Critical** | Concurrent leave submissions bypass overlap check (`[201, 201, 409, 409, 201]`), creating 3 active overlapping leave requests | `audit/out/phase2_followup.json` |
| **BE-02** | Leave / Concurrency | **Critical** | Approve vs. Cancel race (`[200, 200]`) finalizes `APPROVED` request while corrupting `LeaveBalance` pending/used counters (`pending=0` vs `actual=1`, `used=1` vs `actual=0`) | `audit/out/phase2_followup.json`, `phase4_db_results.json` |
| **BE-03** | Leave / Database | **Critical** | `LeaveBalance` stores mutable scalar fields only — zero immutable ledger collection or embedded ledger entries | `LeaveBalance.ts:1-47`, `phase2_domain_b.json` |
| **BE-04** | Settings / Exports / Security | **Critical** | Blind/Fetching SSRF (`CWE-918`) via `Institution.logoUrl` accepting `http://127.0.0.1` (`200`) and fetching it inside PDF export (`ssrfHitCount: 1`) | `academicController.ts:1880-1980`, `calendarExportService.ts:65-115`, `phase2_domain_a.json` |
| **BE-05** | Auth / Session Security | **High** | Stale 15m Access JWTs remain valid (`200 OK` on `/auth/me`) after password rotation and `SUSPENDED` status change | `middleware/auth.ts`, `phase1_and_3_results.json`, `phase2_domain_b.json` |
| **BE-06** | Auth / Rate Limiting | **High** | Rate limiter bypassed via spoofed `X-Forwarded-For` IP rotation (`[401, 401, 401, 401, 401]` past `authMaxRequests=3`) due to unguarded `trust proxy = 1` | `app.ts:81`, `rateLimiters.ts:35-47`, `phase1_and_3_results.json` |
| **BE-07** | Calendar / Leave Engine | **High** | Adding a `HOLIDAY` inside an already-`APPROVED` leave date does not recalculate `countedDays` or refund `LeaveBalance` | `phase2_followup.json`, `phase2_domain_b.json` |
| **BE-08** | Solver / Resilience | **High** | Active solver job ignores `POST /jobs/:id/cancel` mid-search; primary solve uses `isSpare` venue (`ven-56`); `solverJobService` throws unhandled rejection if DB disconnects mid-job | `solverJobService.ts:561-625`, `solver_engine.py:190-197`, `phase2_domain_a.json`, `phase5_6_7_8_results.json` |
| **BE-09** | Supply Chain | **High** | Direct production dependency `exceljs` carries `high` severity vulnerability chain (`unzipper` -> `fstream`) | `audit/out/npm_audit.json` |
| **BE-10** | Secrets / Ops | **High** | Hardcoded JWT production fallback secrets in `docker-compose.prod.yml` (`prod_access_secret_chronosai_32_chars_min`) and sample secrets in git history | `docker-compose.prod.yml:63-64`, `audit/out/phase0_secrets.json` |
| **BE-11** | Mobile Versioning | **Medium** | `AppVersionPolicy` unimplemented (`X-App-Version: 0.0.1` receives `200` with no deprecation/block header) | `phase2_domain_b.json` |
| **BE-12** | Auth / Disclosure | **Medium** | `forgotPassword` and `invite` return plaintext `debugResetToken`/`debugInviteToken` whenever `NODE_ENV !== 'production'` (enabling enumeration/takeover in staging) | `authController.ts:733-742,1174`, `check_micro.ts` |
| **BE-13** | DB / Performance | **Medium** | Partial index on `TimetableSlot` causes `600/600` key/doc scan for `1` returned doc; `GET /teacher/me/bootstrap` executes **28 Mongo queries** (`7x` `leavebalances`), `GET /teacher/me/timetable` executes **19** | `TimetableSlot.ts:130-136`, `teacherController.ts:293-311`, `phase4_db_results.json` |
| **BE-14** | AI Pipeline | **Medium** | Deterministic constraint translator marks contradictory inputs valid (`3/10` on post-seed check; `2/10` in 65-prompt sweep) and logs mode `DETERMINISTIC` rather than `CACHE` on repeat hits | `aiConstraintService.ts`, `phase2_domain_a.json`, `check_micro.ts` |
| **BE-15** | Documentation / Config | **Medium** | `143` `/api/v1/*` routes missing from OpenAPI spec; `12` env vars omitted from `.env.example`; `README.md` omits mobile & new feature docs | `audit/out/phase0_inventory.json` |
| **BE-16** | Media / Containers | **Medium** | `4000x4000` PNG (56 KB -> ~64 MB decoded raster) accepted without dimension cap; `minorproject-server` image is `1.01 GB`; solver container lacks `psutil` (`solverPeakMemoryMb: null`) & unpinned `requirements.txt` | `apps/server/Dockerfile:40-52`, `apps/solver/requirements.txt`, `phase2_domain_a.json`, `phase5_6_7_8_results.json` |
| **BE-17** | Exports | **Low** | `/exports/{pdf/wall-charts,xlsx/master,csv/master}` return `400` without `?timetableId` instead of defaulting to active published timetable | `phase2_domain_b.json`, `phase2_followup.json` |
| **BE-18** | CI / Hygiene | **Low** | Zero `.github/workflows` CI pipelines (`trivy`, `pip-audit`, test/lint gates absent); 3 direct `console.*` calls outside logger | `NO_GITHUB_WORKFLOWS`, `phase5_6_7_8_results.json` |

---

## 4. Detailed Findings (`BE-01` – `BE-18`)

### BE-01 — Concurrent Leave Submission Overlap Race (`CWE-362`)
- **Area:** Leave Engine (`apps/server/src/services/leaveRulesEngine.ts`, `leaveController.ts`)
- **Severity:** **Critical**
- **Steps to Reproduce:** Fire 5 concurrent `POST /api/v1/leave/me/requests` requests for the same teacher on `2026-12-15` (`CL`, `FULL_DAY`) without `Idempotency-Key`.
- **Expected:** At most 1 succeeds (`201`); remaining 4 fail (`409 Overlap`).
- **Actual:** Status array `[201, 201, 409, 409, 201]` — **3 overlapping active `PENDING_HOD` requests** created for `2026-12-15`.
- **Evidence (`audit/out/phase2_followup.json`):**
  ```json
  "concNoKeyStatuses": [201, 201, 409, 409, 201],
  "overlappingActiveRequestsCreatedForDec15": 3
  ```
- **Root Cause:** `leaveRulesEngine.ts:326-350` checks `existingRequests = await LeaveRequest.find(...)` outside a serialized DB lock/transaction and without a unique partial constraint or `LeaveDateLock` collection guarding active `(institutionId, educatorId, dateKey)`.
- **Proposed Fix:** Wrap leave submission in a Mongoose transaction with optimistic balance update and insert per-date lock rows into a dedicated `LeaveDayOccupancy` collection carrying a unique compound index on `(institutionId, educatorId, dateKey, halfDaySlotKey)` for active statuses, deleting on withdraw/reject/cancel.
- **Effort:** Medium (1–2 days).

### BE-02 — Approve vs. Cancel Concurrency Race & Balance Desync (`CWE-362`)
- **Area:** Leave Approvals / Cancellations (`apps/server/src/controllers/leaveController.ts:1062-1235, 636-709`)
- **Severity:** **Critical**
- **Steps to Reproduce:** Create pending request on `2026-12-16`; concurrently send HOD `POST /api/v1/leave/approvals/:id/decide { decision: 'APPROVE' }` and teacher `POST /api/v1/leave/me/requests/:id/cancel`.
- **Expected:** Mutual exclusion via atomic state transition (only one succeeds, the other gets `409 Conflict`), with balance remaining invariant.
- **Actual:** Both HTTP calls returned `200 OK` (`approveStatus: 200, cancelStatus: 200`) leaving `finalStatus: "APPROVED"`, and subsequent DB audit on Tenant A revealed balance corruption (`leaveBalancePending: 0` while `actualPendingRequestsSum: 1`; `leaveBalanceUsed: 1` while `actualApprovedRequestsSum: 0`).
- **Evidence (`audit/out/phase2_followup.json`, `audit/out/phase4_db_results.json`):**
  ```json
  "race16ApproveVsCancel": { "approveStatus": 200, "cancelStatus": 200, "finalStatus": "APPROVED" },
  "balanceMatchesRequests": {
    "leaveBalancePending": 0, "actualPendingRequestsSum": 1,
    "leaveBalanceUsed": 1, "actualApprovedRequestsSum": 0
  }
  ```
- **Root Cause:** Read-modify-write pattern (`findOne` -> inspect `doc.status` -> adjust `LeaveBalance` -> `doc.save()`). Two interleaved requests both pass the status check before either saves.
- **Proposed Fix:** Replace `doc.save()` with atomic conditional `findOneAndUpdate({ _id, status: { $in: allowedFromStatuses }, __v: doc.__v }, { $set: ..., $inc: { __v: 1 } })` inside a transaction before mutating balances.
- **Effort:** Medium (1–2 days).

### BE-03 — Missing Immutable Leave Balance Ledger
- **Area:** Leave Data Model (`apps/server/src/models/LeaveBalance.ts:1-47`)
- **Severity:** **Critical**
- **Steps to Reproduce:** Inspect `LeaveBalance` Mongoose schema and persisted documents in `chronosai_audit.leavebalances` (`phase2_domain_b.json`).
- **Expected:** Every opening credit, accrual, reservation, debit, refund, or manual adjustment appends an immutable ledger transaction so `opening + sum(ledger) === balance`.
- **Actual:** `LeaveBalance` contains only mutable numbers (`openingDays`, `accruedDays`, `adjustmentDays`, `pendingDays`, `usedDays`, `version`) with zero ledger history. When BE-02 or mid-leave holiday edits desynchronize counters, historical reconstruction is impossible.
- **Evidence (`audit/out/phase2_domain_b.json`):**
  ```json
  "leaveBalanceHasLedgerField": false,
  "leaveBalanceFields": ["_id","institutionId","academicYearId","educatorId","policyId","leaveCode","openingDays","accruedDays","adjustmentDays","pendingDays","usedDays","version","__v","createdAt","updatedAt"]
  ```
- **Proposed Fix:** Introduce an append-only `LeaveLedgerEntry` collection (`institutionId`, `balanceId`, `educatorId`, `leaveCode`, `entryType`, `deltaPending`, `deltaUsed`, `deltaAvailable`, `leaveRequestId`, `actorUserId`, `reason`, `createdAt`) mutated transactionally alongside `LeaveBalance`.
- **Effort:** Medium (2 days).

### BE-04 — Blind / Fetching Server-Side Request Forgery (SSRF, `CWE-918`) via `logoUrl`
- **Area:** Settings & PDF Export (`academicController.ts:1880-1980`, `calendarExportService.ts:65-115`)
- **Severity:** **Critical**
- **Steps to Reproduce:**
  1. Start an HTTP listener on `http://127.0.0.1:<port>/ssrf-probe.png`.
  2. Call `PATCH /api/v1/institution` with `{ logoUrl: "http://127.0.0.1:<port>/ssrf-probe.png" }`.
  3. Call `GET /api/v1/exports/calendar/pdf`.
- **Expected:** Private, loopback (`127.0.0.1`, `::1`), link-local (`169.254.169.254`), and RFC1918 addresses must be blocked at both write time and fetch time (with redirect & DNS-rebinding guards).
- **Actual:** `PATCH /api/v1/institution` returned `200`, and `GET /api/v1/exports/calendar/pdf` performed an outbound HTTP GET from the Express process to the loopback probe (`ssrfHitCount: 1`).
- **Evidence (`audit/out/phase2_domain_a.json`):**
  ```json
  "ssrfLoopbackAccepted": 200,
  "ssrfTriggeredOnPdfExport": true,
  "ssrfHitCount": 1,
  "pdfStatusWithSsrf": 200
  ```
- **Root Cause:** `validateAndSanitizeLogoUrl` accepts any `http:`/`https:` URL without hostname/IP validation, and `resolveLogoPngBuffer` directly calls `fetch(logoUrl)`.
- **Proposed Fix:** Only permit safe base64 `data:image/(png|jpeg);base64,...` URIs or verified storage keys; if external URLs remain supported, enforce DNS-resolved public unicast IP filtering pre-connect (`redirect: 'error'`) via a shared `ssrfSafeFetch` helper.
- **Effort:** Small (0.5 day).

### BE-05 — Stale Access JWTs Remain Valid After Password Rotation & Account Suspension
- **Area:** Authentication Middleware (`apps/server/src/middleware/auth.ts:1-90`)
- **Severity:** **High**
- **Steps to Reproduce:** Obtain a teacher JWT; call `POST /api/v1/auth/change-password` (`200`), or have ADMIN call `PATCH /api/v1/teachers/:id/status { status: "SUSPENDED" }`; immediately call `GET /api/v1/auth/me` with the old JWT.
- **Expected:** `401 Unauthorized` after password rotation or suspension.
- **Actual:** Old JWT returned `200 OK` after both password rotation (`oldJwtStill200AfterPasswordRotation: true`) and suspension (`oldJwtStill200AfterUserSuspended: true`).
- **Evidence (`audit/out/phase2_domain_b.json`, `audit/out/phase1_and_3_results.json`):** `changePw` `200` + `SUSPENDED` -> `GET /api/v1/auth/me` returned `200`.
- **Root Cause:** `authenticate()` verifies JWT signature & `exp` statelessly without checking `User.status`, `User.passwordChangedAt`, or a Redis session/tokenVersion cache (`userId -> { tokenVersion, status }`).
- **Proposed Fix:** Add `tokenVersion` to `User` and JWT claims; increment `tokenVersion` on password change, reset, logout-all, and suspension; cache active `(tokenVersion, status)` per `userId` in Redis (`ttl = 15m` with write-through invalidation).
- **Effort:** Small–Medium (1 day).

### BE-06 — Rate Limiter Bypass via Spoofable `X-Forwarded-For` Header
- **Area:** API Gateway Security (`apps/server/src/app.ts:81`, `apps/server/src/middleware/rateLimiters.ts:35-47`)
- **Severity:** **High**
- **Steps to Reproduce:** Configure `authRateLimitMax = 3`; send 5 consecutive failed `POST /api/v1/auth/login` requests incrementing `X-Forwarded-For: 198.51.100.1` .. `.5`.
- **Expected:** Requests 4–5 blocked with `429 Too Many Requests` (especially when direct connection is untrusted, plus account-targeted throttling).
- **Actual:** All 5 requests returned `401 Invalid credentials` (`[401, 401, 401, 401, 401]`) — IP brute-force protection completely bypassed.
- **Evidence (`audit/out/phase1_and_3_results.json`):** `"statusesAcross5DifferentXffIps": [401, 401, 401, 401, 401], "trustProxySetting": 1`.
- **Root Cause:** `app.set('trust proxy', 1)` unconditionally trusts the rightmost `X-Forwarded-For` hop even when Node is directly exposed or behind a single non-stripping hop, and `loginLimiter` keys solely on `req.ip` rather than combining socket IP + account/email+institution compound key.
- **Proposed Fix:** Make `trust proxy` configurable via env (`TRUST_PROXY`, default `false` or explicit CIDR allowlist), and add an account-scoped failure limiter (`institutionCode + normalizedEmail`) alongside IP limiting.
- **Effort:** Small (0.5 day).

### BE-07 — Post-Approval Holiday Added to Calendar Does Not Recalculate Leave Days or Refund Balance
- **Area:** Academic Calendar & Leave Integration (`apps/server/src/controllers/calendarController.ts`, `leaveRulesEngine.ts`)
- **Severity:** **High**
- **Steps to Reproduce:** Approve a 1-day `CL` request on `2026-12-17` (`balUsedAfterApprove: 3`); then call `POST /api/v1/calendar/events` adding a `HOLIDAY` on `2026-12-17` (`201`). Inspect `LeaveRequest.countedDays` and `LeaveBalance.usedDays`.
- **Expected:** Approved leaves intersecting the modified date re-evaluate day counts via `leaveRulesEngine`, decrement/refund `LeaveBalance` via ledger entries, cancel unnecessary `SubstitutionAssignment`s, and notify the teacher/HOD.
- **Actual:** `countedDays` remained `1` and `usedDays` remained `3`.
- **Evidence (`audit/out/phase2_followup.json`, `audit/out/phase2_domain_b.json`):**
  ```json
  "flow17": { "balUsedAfterApprove": 3, "holidayApiStatus": 201, "balUsedAfterHolidayInsideApprovedLeave": 3, "reqCountedDaysAfterHoliday": 1 },
  "holidayRecalculatedApprovedLeave": false
  ```
- **Proposed Fix:** Trigger a transactional/queued leave recalculation sweep whenever `CalendarEvent` or `CalendarDayException` creates/updates/deletes non-working overrides intersecting active `PENDING_*` or `APPROVED` `LeaveRequest` spans.
- **Effort:** Medium (1.5 days).

### BE-08 — Non-Cancellable Active Solve, Primary Spare-Venue Leak & Unhandled DB-Loss Crash
- **Area:** Solver Integration (`apps/server/src/services/solverJobService.ts:561-625`, `apps/solver/solver_engine.py:190-197`)
- **Severity:** **High**
- **Steps to Reproduce / Findings Observed:**
  1. Submit an async job (`202`), immediately call `POST /api/v1/timetables/jobs/:jobId/cancel` (`200`). Server `GET` reported `RUNNING` (`phase2_domain_a.json`) and `chronosai-solver` continued for `14.33s` until `FEASIBLE` completion (`251,281` vars).
  2. Solve `large_55_cohorts` (`15s` cap): `chronosai-solver` assigned spare venue `ven-56` (`isSpare: true`) inside the **primary** solve (`"Assigned spare venue ven-56 in primary solve"`).
  3. During chaos test (`audit/phase5_6_7_8_perf_resilience.ts`), disconnecting Mongoose while an async solver poll/connection settled caused an unhandled promise rejection inside `executeSolveJob`'s catch block (`await SolverJob.findOneAndUpdate(...)` without inner error guard).
- **Root Cause:**
  1. `cancel` flips an in-memory flag / remote status without aborting active OR-Tools `CpSolver.StopSearch()` callback cleanly when mid-search (`wait` interval + worker thread cancellation).
  2. `solver_engine.py:193` only sorts `1 if v.isSpare else 0` as a tie-breaker in candidate venues without excluding `isSpare == True` from the primary solve pass.
  3. `solverJobService.ts:579-625` executes DB recovery writes in `catch (err)` assuming MongoDB is still connected.
- **Proposed Fix:** Wire OR-Tools `CpSolverSolutionCallback.StopSearch()` to cancellation token polling in `apps/solver`; exclude `isSpare` venues in primary solve unless overflow fallback mode is explicitly enabled; wrap `solverJobService` error-persistence writes in defensive `try/catch` logging.
- **Effort:** Medium (1–2 days).

### BE-09 — Direct Production Dependency Vulnerability (`exceljs`)
- **Area:** Dependencies / Supply Chain (`apps/server/package.json`)
- **Severity:** **High**
- **Evidence (`audit/out/npm_audit.json`):** `npm audit --json` reported **32 total vulnerabilities** (`3` critical, `5` high, `24` moderate across `1,435` packages), notably **`exceljs`** (direct production dependency used for XLSX exports/imports) flagged `high` due to unmaintained transitive `unzipper` and deprecated `fstream`/`rimraf`. (`@expo/cli`, `vitest`, `tar`, `minimatch`, `postcss`, `image-size` account for remaining dev/mobile transitive findings.)
- **Proposed Fix:** Replace `exceljs` for workbook parsing/generation with actively maintained streaming/safe alternatives (or patched fork with maintained zip parser) and resolve critical/high `npm audit --omit=dev` issues first.
- **Effort:** Medium (1–2 days).

### BE-10 — Hardcoded JWT Fallback Secrets in `docker-compose.prod.yml` & Git History
- **Area:** Secrets Management (`docker-compose.prod.yml:63-64`)
- **Severity:** **High**
- **Steps to Reproduce:** Inspect `docker-compose.prod.yml` and run regex history scan (`audit/phase0_secrets_and_deps.mjs`).
- **Expected:** Production deployment manifests must require secrets (`:?`) with no embedded fallback strings; sample secrets must not persist in prod configs or active docs.
- **Actual:** Lines `63-64` define `${JWT_ACCESS_SECRET:-prod_access_secret_chronosai_32_chars_min}` and `${JWT_REFRESH_SECRET:-prod_refresh_secret_chronosai_32_chars_min}`. Git history (`b9b77eb`, `9d1172d`, `37beb33`, `340c414`, `cd90262`) also contains `super_secret_chronos_key` and `prod_access_secret_chronosai`. (`.env` is cleanly untracked).
- **Evidence (`audit/out/phase0_secrets.json`):** `"file": "docker-compose.prod.yml", "pattern": "Hardcoded JWT Secret Fallback", "count": 2, "sample": "prod_access_secret_chronosai..."`.
- **Proposed Fix:** Change `:-...` fallbacks in `docker-compose.prod.yml` to required `:?JWT_ACCESS_SECRET must be set` assertions; keep secret placeholders strictly synthetic in docs.
- **Effort:** Trivial (15 min).

### BE-11 — Missing Backend `AppVersionPolicy` Enforcement
- **Area:** Mobile Platform Governance
- **Severity:** **Medium**
- **Steps to Reproduce:** Send `GET /api/v1/teacher/me/bootstrap` with headers `X-App-Version: 0.0.1`, `X-Client-Platform: android`.
- **Expected:** Soft deprecation header (`X-App-Update-Recommended`) or `426 Upgrade Required` against stored `AppVersionPolicy`.
- **Actual:** `200 OK` returned with `oldAppVersionWarningHeader: null`. Model and enforcement middleware are absent.
- **Evidence (`audit/out/phase2_domain_b.json`):** `"oldAppVersionStatus": 200, "oldAppVersionWarningHeader": null`.
- **Proposed Fix:** Add `AppVersionPolicy` collection (`platform`, `minSupportedVersion`, `recommendedVersion`, `updateUrl`, `message`), middleware checking `X-App-Version` + `X-Client-Platform` headers, and Admin CRUD endpoints + contract tests.
- **Effort:** Small–Medium (1 day).

### BE-12 — Plaintext Reset/Invite Tokens Exposed When `NODE_ENV !== 'production'`
- **Area:** Auth Endpoints (`apps/server/src/controllers/authController.ts:733-742, 1174`)
- **Severity:** **Medium**
- **Steps to Reproduce:** Send `POST /api/v1/auth/forgot-password` in `NODE_ENV=test` (or `staging`/`development`) for a valid user vs. a non-existent user.
- **Expected:** Identical `200` response body (`{ message: ... }`) everywhere except explicitly opted-in isolated test hooks (`EXPOSE_DEBUG_TOKENS_FOR_E2E=true` in `NODE_ENV=test` only).
- **Actual:** Valid user returned `debugResetToken` (`157ac9f...`), while unknown email omitted it — breaking anti-enumeration and enabling account takeover if staging runs with `NODE_ENV=staging` or `development`.
- **Evidence (`audit/check_micro.ts` run):** `FORGOT_PW_VALID: 200 HAS_DEBUG_TOKEN: true` vs `FORGOT_PW_NONEXISTENT: 200 {"message":"If that email exists..."}`.
- **Proposed Fix:** Gate debug tokens strictly behind `config.NODE_ENV === 'test' && process.env.EXPOSE_DEBUG_TOKENS === 'true'`.
- **Effort:** Trivial (30 min).

### BE-13 — Partial Index Scan Miss on `TimetableSlot` & 28-Query N+1 on `/teacher/me/bootstrap`
- **Area:** MongoDB Performance (`apps/server/src/models/TimetableSlot.ts:130-136`, `apps/server/src/controllers/teacherController.ts`)
- **Severity:** **Medium**
- **Steps to Reproduce:** Run `EXPLAIN (executionStats)` on `TimetableSlot.find({ institutionId, timetableId, educatorId })` on 10x Stress Tenant B (`600` slots) and count Mongoose queries executed per `GET /teacher/me/bootstrap` & `GET /teacher/me/timetable`.
- **Expected:** `1–2` keys/docs examined per educator query; `<10` deduplicated queries on bootstrap.
- **Actual:**
  - `TimetableSlot_by_educator`: `nReturned: 1`, `totalKeysExamined: 600`, `totalDocsExamined: 600` (scanned entire timetable index!).
  - `GET /teacher/me/bootstrap`: **28 Mongo queries** (`leavebalances: 7` repeated lookups, `institutions: 3`, `educators: 3`, `academicyears: 2`, `leaverequests: 2`).
  - `GET /teacher/me/timetable`: **19 Mongo queries** (`institutions: 2, educators: 2, timetables: 2, courses: 2, cohorts: 2, venues: 2`).
- **Evidence (`audit/out/phase4_db_results.json`):** `explainPlansOnStressTenantB[0]` & `nPlusOneQueryCounts[0..1]`.
- **Root Cause:** `TimetableSlot`'s `{ institutionId: 1, timetableId: 1, educatorId: 1, ... }` index carries `partialFilterExpression: { isOverridden: false }`, forcing planner fallback when `isOverridden` isn't in the query predicate. Meanwhile `teacherController` invokes `resolveDateRange` and `ensureEducatorLeaveBalances` without sharing already-fetched `institution`, `educator`, `timetable`, and `policy` objects.
- **Proposed Fix:** Add non-partial index `{ institutionId: 1, timetableId: 1, educatorId: 1 }` on `TimetableSlot`; refactor `getMyBootstrap` & `getMyTimetable` to pass preloaded context into helpers and bulk-fetch balances/policies in 2 queries (`leavebalances: 7 -> 1`).
- **Effort:** Small–Medium (1 day).

### BE-14 — Deterministic AI Validator Bypass on Contradictory Constraints & Cache Telemetry Label
- **Area:** AI Constraint Pipeline (`apps/server/src/services/aiConstraintService.ts`)
- **Severity:** **Medium**
- **Steps to Reproduce:** Execute `validateAndTranslateConstraint` across 65 prompts with AI disabled (`false`), then inspect contradictory sentences (`audit/check_micro.ts`) and repeat-prompt cache mode.
- **Expected:** Contradictory requests ("across lunch break", "Zero classes per week but require 5 hours weekly") must be rejected with clear validation errors; repeated identical prompts must log `CACHE`.
- **Actual:** `2/10` contradictory prompts passed during the 65-prompt sweep (and `3/10` on post-seed Tenant A state in `check_micro.ts`):
  - `"Schedule Subject 1-5 across break slot 3 for 2 hours continuously"` -> mapped `targetSlot: 2, targetDuration: 2`.
  - `"Zero classes per week but require 5 hours weekly for D1SUB100"` -> matched `5 hours weekly`, ignoring `"Zero classes"`.
  - `"Keep Subject 1-5 in 4 continuous periods across lunch break"` -> produced `CONTIGUOUS_BLOCK` with **omitted** `targetSlot`/`targetDuration`, bypassing `checkIntervalBreakStraddle`.
  - Repeated identical prompts logged `mode: "DETERMINISTIC"` (`repeatCacheMode: "DETERMINISTIC"`), not `"CACHE"`.
- **Evidence (`audit/out/phase2_domain_a.json`, `audit/check_micro.ts`):** `VALID_CONTRADICTORY` output + `"repeatCacheMode": "DETERMINISTIC"`.
- **Proposed Fix:** Reject `CONTIGUOUS_BLOCK` rules lacking `targetDuration` or containing contradictory numeric phrases (`zero` vs positive quota, `both ... and ...`, `across break/lunch`); short-circuit in-memory/Mongo cache lookup before deterministic mode tagging.
- **Effort:** Small (0.5 day).

### BE-15 — OpenAPI, `.env.example` & `README.md` Documentation Drift
- **Area:** Developer Experience & Contract Docs (`openapi.ts`, `.env.example`, `README.md`)
- **Severity:** **Medium**
- **Evidence (`audit/out/phase0_inventory.json`):** `143` live `/api/v1/*` routes undocumented in `openapi.json`, `1` param format discrepancy (`{token}.ics` vs `:tokenFile`), `12` env vars missing from `.env.example`, and `README.md` lacks `apps/mobile` setup and Leave/Substitution/ICS operational runbook notes.
- **Proposed Fix:** Generate/sync OpenAPI schemas for all v1 routers via Zod-to-OpenAPI or structured route descriptors; update `.env.example` and `README.md`.
- **Effort:** Medium (1–2 days).

### BE-16 — Unbounded Image Dimensions, Bloated `1.01 GB` Server Container & Missing Solver `psutil`
- **Area:** Uploads & Container Packaging (`academicController.ts`, `apps/server/Dockerfile:40-52`, `apps/solver/requirements.txt`)
- **Severity:** **Medium**
- **Evidence (`audit/out/phase2_domain_a.json`, `audit/out/phase5_6_7_8_results.json`):**
  1. `4000x4000` PNG (56 KB compressed) accepted (`200`), risking `64 MB` RGBA decompression DoS in `sharp`/`pdfkit`.
  2. `minorproject-server:latest` weighs **`1.01 GB`** because `apps/server/Dockerfile:44-49` copies `apps/mobile/package*.json` and runs workspace-wide `npm ci --omit=dev` (pulling heavy React Native/Expo production deps) before deleting `apps/mobile`.
  3. `minorproject-solver:latest` (`609 MB`) does not install `psutil`, so `/health` returns `solverPeakMemoryMb: null`, and `requirements.txt` uses unpinned `>=` ranges.
- **Proposed Fix:** Enforce max pixel width/height (`<= 2048x2048`) via `sharp().metadata()` prior to decoding; scope `npm ci --workspace=@chronosai/server --workspace=@chronosai/shared-types --omit=dev` in `apps/server/Dockerfile`; pin exact dependencies in `apps/solver/requirements.lock` and add `psutil`.
- **Effort:** Small (0.5–1 day).

### BE-17 — Export Endpoints Return `400` Without Optional `?timetableId`
- **Area:** Exports (`apps/server/src/controllers/exportController.ts`)
- **Severity:** **Low**
- **Evidence (`audit/out/phase2_domain_b.json`, `audit/out/phase2_followup.json`):** Calling `/api/v1/exports/pdf/wall-charts`, `/exports/xlsx/master`, and `/exports/csv/master` without `?timetableId` returns `400` instead of falling back to the active `PUBLISHED` timetable (`/exports/calendar/pdf` & `/calendar/ics` return `200`). With `?timetableId`, all 5 concurrent exports succeed (`200 OK`).
- **Proposed Fix:** Fall back to the tenant's latest `PUBLISHED` timetable when `?timetableId` is omitted (returning `404` only if none is published).
- **Effort:** Trivial (30 min).

### BE-18 — Missing CI Workflows & Direct `console.*` Calls
- **Area:** Operations & Observability
- **Severity:** **Low**
- **Evidence:** Zero `.github/workflows` pipelines exist (`NO_GITHUB_WORKFLOWS`), leaving container CVE scans (`trivy`/`grype`), `pip-audit`, lint, typecheck, and Vitest gates unautomated on PRs. Static scan found `3` direct `console.*` calls outside logger/seeds/migrations (`phase5_6_7_8_results.json`).
- **Proposed Fix:** Add `.github/workflows/ci.yml` (lint, typecheck, server+solver pytest/vitest, `npm audit`/`pip-audit`, `trivy`) and replace the 3 direct console calls with `logger`.
- **Effort:** Small (0.5 day).

---

## 5. Phase 1 Endpoint Functional & RBAC Matrix (`61` Endpoints Audited)

Every row below reflects live HTTP execution against `chronosai_audit` (`audit/out/phase1_and_3_results.json`, step `9110`). Notice that earlier automated script alerts (`AUTH-SESSIONS`, `VIEWER` on read-only `GET` routes, `ADMIN`/`COORDINATOR` on `colleagues`/`peer-requests`, `COORDINATOR` on `substitutions/candidates`) matched **intentional** middleware permissions (`authenticate`, `requireRole(..., 'VIEWER')`, `teachingRoles`). Protected routes uniformly rejected `ANON` (`401`), forged/expired/`alg=none` JWTs (`401`), unauthorized write roles (`403`), cross-tenant `Tenant B -> Tenant A` probes (`404` on `DEPT-GET` & `TT-GET`), and malformed ObjectIds (`400`).

| Endpoint ID | Method & Path (Sample) | `ANON` | `ADMIN` | `COORD` | `HOD` | `TEACHER` | `VIEWER` | Expired/Bad/`alg=none` | Notes / Pagination |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `AUTH-PREVIEW` | `GET /auth/institution-preview?code=AUDIT-A` | 200 | 200 | 200 | 200 | 200 | 200 | N/A | Public preview |
| `AUTH-ME` | `GET /auth/me` | 401 | 200 | 200 | 200 | 200 | 200 | 401/401/401 | **BE-05** (stale JWT) |
| `AUTH-USERS` | `GET /auth/users` | 401 | 200 | 403 | 403 | 403 | 403 | 401/401/401 | PASS |
| `AUTH-SESSIONS` | `GET /auth/sessions` | 401 | 200 | 200 | 200 | 200 | 200 | 401/401/401 | Own sessions per user |
| `AUTH-INVITE` | `POST /auth/invite` | 401 | 400 | 403 | 403 | 403 | 403 | 401/401/401 | **BE-12** (`debugInviteToken` in non-prod) |
| `AUTH-SIGNUP-BAD` | `POST /auth/signup` (bad body) | 400 | 400 | 400 | 400 | 400 | 429 | N/A | Signup rate limit hit at 6th req (`429`) |
| `ONBOARD-STATE` | `GET /onboarding/state` | 401 | 200 | 200 | 403 | 403 | 403 | 401/401/401 | PASS |
| `ONBOARD-FEAS` | `POST /onboarding/feasibility-check` | 401 | 200 | 200 | 403 | 403 | 403 | 401/401/401 | PASS |
| `INST-GET` | `GET /institution` | 401 | 200 | 200 | 200 | 403 | 200 | 401/401/401 | PASS |
| `INST-PATCH` | `PATCH /institution` | 401 | 200 | 403 | 403 | 403 | 403 | 401/401/401 | **BE-04** (SSRF) |
| `DEPT-LIST` / `DEPT-GET` | `GET /departments` & `/:id` | 401 | 200 | 200 | 200 | 403 | 200 | 401/401/401 | Cross-tenant=`404`, BadID=`400`, Missing=`404` |
| `DEPT-CREATE` | `POST /departments` | 401 | 201 | 409 | 403 | 403 | 403 | 401/401/401 | PASS |
| `PROG` / `COHORT` / `SG` / `VT` / `VENUE` / `EDU` / `COURSE` / `BASKET` / `OFFER` / `RULES` `LIST` | `GET /*` (10 collections) | 401 | 200 | 200 | 200 | 403 | 200 | 401/401/401 | PASS (`VIEWER` read-only) |
| `RULES-AI-AUDITS` | `GET /rules/ai-audits` | 401 | 400 | 400 | 400 | 403 | 400 | 401/401/401 | Requires query context |
| `TT-LIST` / `TT-ACTIVE` / `TT-GET` | `GET /timetables*` | 401 | 200 | 200 | 200 | 403 | 200 | 401/401/401 | `TT-GET` cross-tenant=`404`, BadID=`400` |
| `TT-JOBS-LIST` | `GET /timetables/jobs` | 401 | 200 | 200 | 200 | 403 | 403 | 401/401/401 | Pagination p0/pNeg/pHuge/pPast/pAlpha=`200` |
| `EXP-PDF`/`CSV`/`XLSX`/`JSON` | `GET /exports/*` (4 endpoints) | 401 | 400 | 400 | 400 | 403 | 400 | 401/401/401 | **BE-17** (`400` without `?timetableId`; `200` with it) |
| `CAL-YEARS`/`TERMS`/`EVENTS`/`RANGE`/`SUMMARY`/`PACKS`/`EXAMS` | `GET /calendar/*` (7 endpoints) | 401 | 200 | 200 | 200 | 200 | 200 | 401/401/401 | `CAL-EVENTS` pagination clean (`22` docs on huge limit) |
| `CAL-SUGGEST` | `GET /calendar/holidays/suggest` | 401 | 200 | 200 | 200 | 403 | 403 | 401/401/401 | PASS |
| `IMP-TT-LIST` / `IMP-TPL` | `GET /import/*` | 401 | 200 | 200 | 403 | 403 | 403 | 401/401/401 | PASS |
| `TEACHER-ACCTS` | `GET /teachers/accounts` | 401 | 200 | 200 | 200 | 403 | 403 | 401/401/401 | PASS |
| `TEACHER-BOOT`/`TT`/`CAL`/`SUBS`/`ICS` | `GET /teacher/me/*` (5 endpoints) | 401 | 403* | 403* | 403* | 200 | 403 | 401/401/401 | `*403` Educator Profile Not Linked when user lacks `educatorId` |
| `TEACHER-COLS` | `GET /teacher/me/colleagues` | 401 | 200 | 200 | 200 | 200 | 403 | 401/401/401 | `teachingRoles` allowed |
| `LEAVE-POLICIES` | `GET /leave/policies` | 401 | 200 | 200 | 200 | 200 | 200 | 401/401/401 | PASS |
| `LEAVE-BAL` / `LEAVE-ME-REQS` | `GET /leave/me/*` | 401 | 403* | 403* | 403* | 200 | 403 | 401/401/401 | `*403` when user lacks `educatorId`; pagination=`200` |
| `LEAVE-PEER` | `GET /leave/peer-requests` | 401 | 200 | 200 | 200 | 200 | 403 | 401/401/401 | `teachingRoles` allowed |
| `LEAVE-APPROVALS` | `GET /leave/approvals` | 401 | 200 | 403 | 200 | 403 | 403 | 401/401/401 | Dept-scoped; pagination=`200` |
| `SUB-CANDS` | `GET /substitutions/candidates` | 401 | 200 | 200 | 200 | 403 | 403 | 401/401/401 | PASS |
| `NOTIF-ME` | `GET /notifications/me` | 401 | 200 | 200 | 200 | 200 | 200 | 401/401/401 | Pagination=`200` (`0` items) |
| `AUDIT-LOGS` / `METRICS` | `GET /audit-logs` & `/metrics` | 401 | 200 | 403 | 403 | 403 | 403 | 401/401/401 | Admin-only verified |
| `DOCS-JSON` / `HEALTH` / `ACCT-DEL` | Public root/meta routes | 200 | 200 | 200 | 200 | 200 | 200 | N/A | Public health & OpenAPI JSON |

---

## 6. Domain, Security & Verification Results (What Passed with Evidence)

### 6.1 Domain Feature Verification (`audit/out/phase2_*.json`, `check_micro.ts`)
- **Settings Logo Validation (`phase2_domain_a.json`):** Valid PNG (`200`), JPG (`200`), clean SVG (`200`) accepted; `<script>` SVG (`400`), `onload=` SVG (`400`), spoofed text `.png` (`400`), 0-byte (`400`), corrupt PNG header (`400`), and `>2MB` (`400`) all rejected. Single source of truth confirmed (`solverSlotsPerDay: 6`, `solverSlotMinutes: 60`, `solverDays: [1..5]`).
- **OR-Tools Independent 0-Indexed Oracle (`phase2_followup.json`, `phase2_domain_a.json`):**
  - `small_4_cohorts`: `OPTIMAL`, `122.84 ms`, `24/24` sessions, **0 hard violations**, deterministic across `randomSeed: 777`.
  - `realistic_24_cohorts`: `FEASIBLE`, `6,368.67 ms` (6s–10s budgets), `168/168` sessions, **0 hard violations**.
  - `large_55_cohorts`: `FEASIBLE` at 15s (`17,116.88 ms`, `385/385` sessions), `TIMEOUT` at 6s (`7,764.62 ms`, `0` sessions).
  - `tight` (6 cohorts, 90% load): `OPTIMAL`, `1,466.27 ms`, `102/102` sessions.
  - `infeasible`: `INFEASIBLE` with accurate MUS (`"Structural overload on Educator 'Educator 0': assigned 32 hrs/wk, max available is 29 hrs."`).
  - `tinyTimeoutUnknown` (`0.001`s float): rejected cleanly with FastAPI `422 int_from_float`.
  - `incrementalVsFull` (`realistic_24_cohorts` tight instance): full `10,671 ms` vs hint `10,650 ms`.
- **AI 65-Prompt Corpus (AI disabled baseline, `phase2_domain_a.json`):** `0` unhandled errors; `overlongRejected: 1/1`; `injection: 0/9 valid`; `ambiguous: 0/10 valid`; `unsupported: 0/10 valid`; `clear: 9/15 valid`; `65/65` `AIConstraintAudit` entries recorded. (See **BE-14** for contradictory rules).
- **Academic Calendar (`phase2_domain_a.json`):** Leap boundary (`2028-02-28`, `2028-02-29`, `2028-03-01`) and year boundary (`2026-12-31`..`2027-01-04`) projected cleanly.
- **Timetable Import (`phase2_domain_b.json`):** Clean grid (`201`, `0` hard conflicts, `3` expected `WORKLOAD_QUALITY` warnings); planted double-booking (`200`, `HARD_CONFLICT` caught `"Prof. Faculty AUDIT-A 1 is double-booked on Day 1 Period 1..."`); merged XLSX (`201`), formula injection (`201` neutralized), UTF-16 (`201`), XXE XML payload (`xxeHitCount: 0`); rejected 0-byte (`422`), corrupt ZIP (`422`), encrypted OLE2 (`422`), and `>5MB` (`413`); commit (`200`) & rollback (`200`) succeeded.
- **Leave Engine, Substitutions, ICS & Forgot/Reset (`phase2_domain_b.json`, `phase2_followup.json`, `check_micro.ts`):**
  - Day counting parity: `CL (NONE)` Aug 14–17 = **`2`**, `EL (ENCLOSED_ONLY)` Aug 14–17 = **`4`**, `HALF_DAY` = **`0.5`**, leap span Feb 28–Mar 1 = **`3`**.
  - `Idempotency-Key` deduplication returned identical `request.id`.
  - Notifications & ICS feeds redacted sensitive leave reason/medical text (`medicalLeakedInNotif: false`, `icsLeakedSensitiveReasonOrLeaveCode: null`, `CONTAINS_SENSITIVE_REASON: false` on `11,051`-byte ICS response).
  - Password reset token verified **single-use** (`RESET_FIRST: 200`, `RESET_REUSE: 400 Invalid or Expired Token`).
  - Cancelling approved leave released `usedDays` (`3 -> 2`) and cancelled linked `SubstitutionAssignment`s (`subsActiveAfterCancel: 0`).

### 6.2 Security Headers, Injection & Mutation Testing
- **Headers & CORS (`phase1_and_3_results.json`):** `ACAO: http://localhost:5173`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, strict `CSP`, `X-Powered-By` stripped (`null`).
- **Injection & Validation:** NoSQL operators rejected (`noSqlLoginStatus: 400`, `noSqlDeptStatus: 422`), `__proto__` did not pollute `Object.prototype` (`protoPollutedGlobal: false`), unvalidated institution settings rejected (`422`).
- **Targeted Fault Injection / Mutation Check (`audit/out/phase8_quality_mutation.json`):** **`3/3` mutants killed** by existing tests (disabling `ENCLOSED_ONLY` sandwich logic, disabling anti-self-approval guard, disabling AI break-straddle rejection all triggered exit code `1`). Zero circular imports (`0`) and zero dead unreferenced server files (`0`).

---

## 7. Before-Fix Performance, Database & Resilience Baselines

### 7.1 HTTP Load & Event-Loop Profile (`audit/out/phase5_6_7_8_results.json`)
Executed against live Express + `chronosai_audit` (`AUDIT-B` 10x dataset) and `chronosai-solver`:

| Scenario | Concurrency | Requests | Elapsed | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Status Summary |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `login` (Argon2id) | 5 | 10 | 0.44s | 22.6 | 185.00 | 218.27 | 218.27 | `10 x 200` |
| `login` (Rate Limit) | 20 / 40 | 40 / 80 | 0.06s / 0.08s | 713.5 / 1,033.8 | 28.00 / 37.30 | 33.92 / 50.83 | 34.57 / 51.16 | `40/80 x 429` |
| `teacher_schedule_14d` | 5 | 25 | 0.27s | 94.1 | 34.99 | 150.16 | 150.21 | `25 x 200` |
| `teacher_schedule_14d` | 20 | 100 | 0.41s | 245.4 | 79.67 | 103.90 | 122.88 | `100 x 200` |
| `teacher_schedule_14d` | 40 | 200 | 0.76s | 263.0 | 149.41 | 178.52 | 259.69 | `200 x 200` |
| `calendar_year_365d` | 5 | 15 | 0.73s | 20.5 | 202.85 | 399.89 | 399.89 | `15 x 200` |
| `calendar_year_365d` | 20 | 60 | 2.07s | 29.0 | 685.55 | 734.41 | 744.52 | `60 x 200` |
| `calendar_year_365d` | 40 | 120 | 3.99s | 30.1 | 1,327.66 | 1,702.27 | 1,720.04 | `120 x 200` |
| `schedule_during_solve` | 10 | 30 | 0.30s | 100.0 | 75.04 | 160.85 | 208.37 | `30 x 200` (async job `202`) |

- **Event-Loop Lag (`p99`):** `407.11 ms` baseline -> `326.11 ms` during background solve (worker offload prevents solver CPU starvation).
- **Bounded Soak Test (`20s` continuous run, not 30m):** `1,959` requests, **`0` 5xx errors**, RSS `651.7 MB -> 461.0 MB` (`-190.7 MB`, no monotonic RSS leak over bounded window).

### 7.2 MongoDB `EXPLAIN` Plans (`AUDIT-B`, `audit/out/phase4_db_results.json`)
| Query Label | Index Stage | `nReturned` | `totalKeysExamined` | `totalDocsExamined` | Exec (ms) | Verdict |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| `TimetableSlot_by_educator` | `IXSCAN` | 1 | **600** | **600** | 4 | **FAIL (BE-13: partial index miss)** |
| `TimetableSlot_by_day_period` | `IXSCAN` | 20 | 22 | 20 | 3 | PASS |
| `CalendarEvent_by_date_range` | `IXSCAN` | 106 | 107 | 107 | 3 | PASS |
| `LeaveRequest_approval_queue` | `IXSCAN` | 8 | 8 | 8 | 3 | PASS |
| `LeaveRequest_by_educator` | `IXSCAN` | 1 | 1 | 1 | 3 | PASS |
| `SubstitutionAssignment_clash_check` | `IXSCAN` | 0 | 0 | 0 | 3 | PASS |
| `Notification_inbox` | `IXSCAN` | 0 | 0 | 0 | 3 | PASS |
| `AuditLog_recent` | `FETCH` | 0 | 0 | 0 | 3 | PASS |

### 7.3 Backup/Restore & Resilience (`phase4_db_results.json`, `phase5_6_7_8_results.json`)
- **Backup & Restore (`mongodump` -> `mongorestore`):** Dumped `chronosai_prod` (`35` collections, `125` documents) and restored cleanly into `chronosai_restore_audit` in **`3,582 ms`** with **`0` mismatched collections**.
- **Chaos & Fail-Fast Probes:**
  - Unreachable solver sync solve (`127.0.0.1:59999`): returned RFC 7807 **`503 Solver Service Unavailable`** (`323ms`).
  - Disconnected DB: `/health?ready=true` returned **`503 degraded`**, `/institution-preview` returned `500` (Note **BE-08**: active background `solverJobService` poll threw unhandled rejection on DB disconnect).
  - Invalid `JWT_ACCESS_SECRET` (<32 chars): fail-fast exit `1` (`EnvironmentValidationError`).
  - Graceful `SIGTERM` (`dist/index.js`): booted (`PORT 5062`) and exited cleanly on `SIGTERM`.

---

## 8. Key Risks
1. **Financial / Compliance & Payroll Integrity Risk (BE-01, BE-02, BE-03, BE-07):** Concurrent mobile submissions/approvals or mid-term holidays can create duplicate overlapping leaves and irreversibly drift leave balances without an audit ledger.
2. **Internal Network Compromise Risk (BE-04):** Unauthenticated or low-privilege internal metadata/port scanning via `logoUrl` SSRF during PDF generation.
3. **Revocation Window Risk (BE-05, BE-06, BE-12):** Suspended users keep access up to 15m; spoofed `XFF` enables brute-force bypass; non-prod `debugResetToken` leaks in staging if misconfigured.
4. **Operational & Scaling Risk (BE-08, BE-13, BE-16):** At `1,328 ms` p50 (`c=40`) for `/calendar/range` + 28-query bootstrap + 600-doc `TimetableSlot` scan + `1.01 GB` container footprint, scaling beyond a few concurrent cohorts will saturate DB connections quickly.

---

## 9. Prioritized Phase 9 Fix Plan (1 Commit = 1 Issue + Regression Test)

> **Phase 9 Status:** Executed across commits `adce85a` through `faabf8b` (all 18 findings closed + import rollback restoration fix).

1. **Commit 1 (`BE-04`):** SSRF-safe `logoUrl` validation + IP/DNS/redirect guard in `academicController.ts` & `calendarExportService.ts` + regression test.
2. **Commit 2 (`BE-01`, `BE-02`):** Transactional `LeaveDayOccupancy` unique constraint & atomic compare-and-set state machine transitions on submit/decide/cancel + concurrency regression tests.
3. **Commit 3 (`BE-03`):** Introduce append-only `LeaveLedgerEntry` model & zero-discrepancy invariant checks across all leave mutations + migration/backfill + regression test.
4. **Commit 4 (`BE-07`):** Trigger automatic active/approved leave recalculation + ledger adjustment + notification when calendar holidays/exceptions change + regression test.
5. **Commit 5 (`BE-05`, `BE-06`, `BE-12`):** Token-version JWT revocation (Redis cache + `passwordChangedAt`/`status` enforcement), `TRUST_PROXY` + account+IP rate limiting, and strict gating of `debugResetToken`/`debugInviteToken`.
6. **Commit 6 (`BE-08`):** True solver `StopSearch()` cooperative cancellation, exclusion of `isSpare` venues in primary solve pass, and defensive `try/catch` DB-down guards in `solverJobService.ts`.
7. **Commit 7 (`BE-10`, `BE-09`):** Require `JWT_*_SECRET` via `:?` in `docker-compose.prod.yml` and replace `exceljs` high-severity vulnerability chain.
8. **Commit 8 (`BE-13`):** Non-partial `{ institutionId: 1, timetableId: 1, educatorId: 1 }` index on `TimetableSlot` and deduplicated preload queries in `teacherController.ts` (`28 -> <=10` queries).
9. **Commit 9 (`BE-14`):** Reject contradictory AI rules (`zero` vs positive quotas, missing `CONTIGUOUS_BLOCK` intervals, `"across break"`) and emit `CACHE` mode properly.
10. **Commit 10 (`BE-11`):** Implement `AppVersionPolicy` model, middleware (`X-App-Version`/`X-Client-Platform` soft warning & `426` block), admin endpoints, and oldest-version OpenAPI contract test.
11. **Commit 11 (`BE-16`, `BE-17`, `BE-18`, `BE-15`):** Image dimension limit (`<=2048px`), server workspace-scoped Dockerfile (`<350 MB`), solver `psutil` + lockfile, default active timetable on exports, `.github/workflows/ci.yml`, logger cleanup, and OpenAPI/`.env.example`/`README.md` sync.
12. **Final Verification Re-Run:** Re-execute the entire audit harness + Vitest + Pytest against post-fix builds and append a **Before/After** delta table to this report.

---

## 10. Post-Fix Verification & Before/After Delta (`BE-01` – `BE-18`)

### 10.1 Finding-by-Finding Before/After Evidence Table

| ID | Severity | Commit(s) | Before (Baseline) | After (Post-Fix Verified) | Verification Source |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **BE-01** | **Critical** | `3855bc1` | 5 concurrent overlapping submissions: `[201, 201, 409, 409, 201]` (`3` overlapping active requests) | `[201, 409, 409, 409, 409]` (`1` created on Dec 15 & Dec 22); 8-way concurrency `1/8`; `HALF_DAY` vs `PERIOD_WISE` overlap & concurrency locked (`[201, 409]`) | `leave-concurrency.test.ts`, `phase2_followup.json`, `phase4_db_results.json` |
| **BE-02** | **Critical** | `3855bc1` | Approve vs. Cancel race returned `[200, 200]` and corrupted `LeaveBalance` (`pending=0` vs `1`, `used=1` vs `0`) | Approve vs. Cancel serialized as `[409, 200]` (`WITHDRAWN`); dual-approver race serialized as `[200, 409]`; partial cancel updates `dayBreakdown`/`toDateKey` and blocks repeat double-refund (`409`) | `leave-concurrency.test.ts`, `leave-ledger.test.ts`, `phase2_followup.json`, `phase4_db_results.json` |
| **BE-03** | **Critical** | `981d632` | Flat mutable counters only on `LeaveBalance`; zero immutable ledger history | Append-only `LeaveLedgerEntry` (`leaveledgerentries`) + `migration0007` backfill + `reconcileLeaveBalanceLedger`: **`84/84` Tenant A & `80/80` Tenant B balances with `0` discrepancies** | `leave-ledger.test.ts`, `phase2_domain_b.json`, `phase4_db_results.json` |
| **BE-04** | **Critical** | `adce85a` | `PATCH /institution` accepted `http://127.0.0.1` (`200`); PDF export hit loopback probe (`ssrfHitCount: 1`) | Loopback/RFC1918/HTTP rejected (`400`); legacy DB `logoUrl` blocked at export fetch (`ssrfTriggeredOnPdfExport: false`, `ssrfHitCount: 0`, PDF `200`) | `ssrf-logo.test.ts`, `phase2_domain_a.json` |
| **BE-05** | **High** | `2ec5fdb` | Old 15m Access JWT returned `200` after password rotation and `SUSPENDED` status | `tokenVersion` + Redis/DB session check immediately rejects stale JWTs with `401` (`sameJwtWorksAfterPasswordChange: false`, `oldJwtStill200AfterUserSuspended: false`) | `auth-hardening.test.ts`, `phase1_and_3_results.json`, `phase2_domain_b.json` |
| **BE-06** | **High** | `2ec5fdb` | Spoofed `X-Forwarded-For` bypassed login limiter (`[401, 401, 401, 401, 401]`, `trustProxy=1`) | `TRUST_PROXY` defaults to `false` + compound account limiter; 5 XFF requests throttled at `[401, 401, 401, 429, 429]` | `auth-hardening.test.ts`, `phase1_and_3_results.json` |
| **BE-07** | **High** | `c1836a5` | Adding `HOLIDAY` inside approved leave left `countedDays=1`, `usedDays` unchanged | `POST /calendar/events` recalculates active/approved leaves (`countedDays: 1 -> 0`, `usedDays: 2 -> 1`), appends refund ledger entry, cancels substitutions, notifies users | `leave-holiday-recalc.test.ts`, `phase2_followup.json`, `phase2_domain_b.json` |
| **BE-08** | **High** | `bb69adb` | Active solve ignored `/cancel`, assigned spare `ven-56` in primary solve, threw unhandled rejection on DB disconnect | Cooperative `StopSearch()` returns `CANCELLED` (`202 -> 200 -> CANCELLED`); `spareVenuesUsedInPrimarySolve: []` across small/realistic/large; defensive DB-loss `try/catch` | `solver-resilience.test.ts`, `test_solver_be08.py`, `phase2_domain_a.json`, `phase2_followup.json` |
| **BE-09** | **High** | `ce41d0c` | Direct prod dependency `exceljs` had high-severity transitive vulns (`unzipper`/`fstream`) | Replaced `exceljs` with pure-TS `fflate` `xlsxCodec`; `npm audit --workspace=@chronosai/server --omit=dev --audit-level=high` reports **`0` vulnerabilities** | `xlsx-codec-and-secrets.test.ts`, `npm audit` |
| **BE-10** | **High** | `ce41d0c` | Hardcoded JWT fallback strings in `docker-compose.prod.yml` | Replaced `:-...` with fail-closed `:?JWT_*_SECRET must be set` assertions (historical pre-Phase-9 commits remain in git log unless history is rewritten) | `xlsx-codec-and-secrets.test.ts`, `docker-compose.prod.yml` |
| **BE-11** | **Medium** | `94cea6f` | No `AppVersionPolicy`; `X-App-Version: 0.0.1` returned `200` with no headers | `AppVersionPolicy` model + middleware (with ASCII header sanitization) + Admin CRUD; `X-App-Version: 0.0.1` (`android`) returns **`426`** with `X-App-Update-Required: true` | `app-version-policy.test.ts`, `phase2_domain_b.json` |
| **BE-12** | **Medium** | `2ec5fdb` | Plaintext `debugResetToken`/`debugInviteToken` returned whenever `NODE_ENV !== 'production'` | Strictly gated behind `NODE_ENV === 'test' && EXPOSE_DEBUG_TOKENS === 'true'` (`HAS_DEBUG_TOKEN: false` by default) | `auth-hardening.test.ts`, `audit/check_micro.ts` |
| **BE-13** | **Medium** | `03dfbbe` | `TimetableSlot_by_educator` scanned `600/600` docs; `/teacher/me/bootstrap` ran `28` queries, `/timetable` ran `19` | Non-partial index (`migration0008`) scans **`1/1` doc (`1ms`)**; `/teacher/me/timetable` reduced **`19 -> 6` queries**; `/bootstrap` cold-cache **`28 -> 10` queries** (bulk `insertMany` for missing balances + `$lookup` preload) | `teacher-query-efficiency.test.ts`, `phase4_db_results.json` |
| **BE-14** | **Medium** | `bf4b8bd` | Deterministic validator accepted `2/10` (`3/10` post-seed) contradictory inputs; cache logged `DETERMINISTIC` | Contradictory corpus **`0/10` valid (`10/10` rejected)**; repeat hits emit **`repeatCacheMode: "CACHE"`** | `ai-contradiction-and-cache.test.ts`, `phase2_domain_a.json`, `audit/check_micro.ts` |
| **BE-15** | **Medium** | `546e131` | `143` `/api/v1/*` routes missing from OpenAPI + 1 param mismatch; `12` env vars omitted; `README.md` outdated | **`198/198` v1 routes documented (`0` missing, `0` drift)**; **`26/26` `EnvConfigSchema` keys in `.env.example`**; `README.md` documents `apps/mobile`, leave ledger, `AppVersionPolicy`, ICS | `hardening-docs-exports.test.ts`, `phase0_inventory.json` |
| **BE-16** | **Medium** | `546e131` | `4000x4000` PNG accepted (`200`); `minorproject-server` `1.01 GB`; solver `peakMemoryMb: null` | `>2048x2048` raster logos rejected (`400`) via IHDR/`sharp` guard; `minorproject-server` slimmed **`1.01 GB -> 377 MB`** (`85.7 MiB` compressed); live solver `/health` reports **`peakMemoryMb: 116.62`** (`psutil` + `requirements.lock`) | `hardening-docs-exports.test.ts`, `academic-crud.test.ts`, `phase2_domain_a.json`, Docker build |
| **BE-17** | **Low** | `546e131`, `faabf8b` | `/api/v1/exports/{pdf/wall-charts,xlsx/master,csv/master}` returned `400` without `?timetableId` | Defaults to latest `PUBLISHED` timetable on `/api/v1/exports/*` (`concurrentExportStatuses: [200,200,200,200,200]`); also fixed `rollbackImportSession` to restore archived `PUBLISHED` timetables | `hardening-docs-exports.test.ts`, `timetable-import.test.ts`, `phase2_domain_b.json` |
| **BE-18** | **Low** | `546e131` | Zero `.github/workflows` CI; `3` direct `console.*` calls outside logger | Added `.github/workflows/ci.yml` (lint, typecheck, Vitest, solver unittest, `npm audit`, `pip-audit`, Trivy); **`0` direct `console.*` calls** in runtime server code | `hardening-docs-exports.test.ts`, `phase5_6_7_8_results.json` |

### 10.2 Post-Fix Quality, Test & Resilience Summary

| Verification Gate | Command / Harness | Post-Fix Result |
| :--- | :--- | :--- |
| **TypeScript Check** | `npm run typecheck` (`shared-types`, `server`, `client`) + `mobile` | **PASS** (`0` errors across all 4 workspaces) |
| **ESLint (`eslint .`)** | `npm run lint` | **PASS** (`0` errors, `19` pre-existing warnings in tests/audit scripts) |
| **Workspace Build** | `npm run build` | **PASS** (`shared-types`, `server`, `client` built cleanly) |
| **Server Test Suite** | `npm run test --workspace=@chronosai/server` | **PASS** (**36/36 files**, **267/267 tests**, including `11` new Phase 9 regression suites) |
| **Shared Types / Client / Mobile** | `vitest run` per workspace | **PASS** (`38/38` `shared-types`, `161/161` `client`, `3/3` `mobile`) |
| **Python Solver Suite** | `python -m unittest discover -s apps/solver/tests -v` | **PASS** (**25/25 tests**, including `BE-08` `StopSearch()` & spare-venue isolation) |
| **Playwright Browser E2E** | `npx tsx scripts/e2e-playwright.mjs` | **PASS** (all 6 user journeys + 40 responsive/theme matrix checks `1440..390` + 125%/150% DPI, `0` console errors) |
| **Migrations (`0001`–`0008`)** | `migrate:up`, idempotency, `migrate:down`, re-up on `chronosai_audit_empty` | **PASS** (`0001`–`0008` applied, idempotent, `0008` rolled back & re-applied) |
| **Server Prod Dependency Audit** | `npm audit --workspace=@chronosai/server --omit=dev --audit-level=high` | **PASS** (`0` high/critical production vulnerabilities) |
| **Static Hygiene & Mutation** | `phase5_6_7_8_perf_resilience.ts` + `phase8_quality_and_mutation.ts` | **PASS** (`0` TODOs, `0` empty catches, `0` circular imports, `0` unreferenced files, **`3/3` mutants killed**, `2,028` soak requests with `0` 5xx errors) |
| **Post-Fix Container Rebuild** | `docker compose -f docker-compose.prod.yml up -d --build solver server` | **PASS** (`minorproject-server:latest` = `377 MB` / `85.7 MiB` compressed; `chronosai-solver` live `/health` `peakMemoryMb: 116.62`) |
