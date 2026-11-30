# ChronosAI Backend & Database Audit (Phase 0 Baseline)

- **Audit Date:** 2026-11-30
- **Repository Baseline Commit:** `8bdeb4c` (clean working tree on `main`)
- **Scope:** Phase 0 discovery, stack and config mapping, architecture overview and request flows `(a)`-`(e)`, Mermaid ERD across all 16 collections, empirical baseline measurements (build, lint, typecheck, tests, dependency audit, 3-tier solver benchmarks with variable/constraint/memory profiling, all 96 Express endpoints + 3 solver endpoints individually timed, MongoDB `EXPLAIN` & `system.profile` hotspots), severity-ranked findings, and architectural trade-offs before Phase 1-9 schema/API modifications.

---

## 1. Stack, Runtime & Configuration Map

| Layer | Technology & Observed Version | Implementation / Verification Notes |
| --- | --- | --- |
| **Runtime (API)** | Node.js `v24.20.0`, npm `11.19.0` | Local workspace runs Node `24.20.0`; `apps/server/Dockerfile` pins `node:22-alpine`. |
| **API Framework** | Express `^4.21.2` + TypeScript `5.7.3` (`tsx` in dev, `tsc` build) | Monorepo workspaces: `packages/shared-types`, `apps/server`, `apps/client`. Live server on `:5000`. |
| **Frontend Client** | React `^19.0.0`, Vite `6.2.0`, Tailwind CSS `^4.0.9` | Live dev server on `:5173` proxying `/api` to `:5000`. Root `package.json` declares mismatched `vite ^7.3.8` / `vitest ^3.2.7` in `"dependencies"`. |
| **ODM / Validation** | Mongoose `^9.12.2`, Zod `^3.24.2` | Multi-tenant plugin via `AsyncLocalStorage` (`TenantContext`). Request body Zod validation is missing on all 12 CRUD/institution `PUT`/`PATCH` update handlers. |
| **Database Engine** | MongoDB `v8.3.2` standalone (`wiredTiger`) on `:27017` | `docker-compose*.yml` pins `mongo:7.0`. Local `chronosai_dev` (16 collections, `3.53 MB` on disk). Standalone mode disables multi-document ACID transactions. |
| **Task Queue** | **None implemented** (phantom Redis dependency) | `REDIS_URL` is required by `validateEnv()` (`packages/shared-types/src/env.ts:7`) and provisioned in `docker-compose*.yml`, but Redis `:6379` is not running and zero code imports `redis`/`ioredis`/`bullmq`. Client `SolverExecutionModal.tsx:76` fakes a 450ms `QUEUED -> SOLVING` animation. |
| **Solver Microservice** | Python `3.14.5`, FastAPI `0.139.0`, Pydantic `2.13.4`, Uvicorn `0.49.0`, OR-Tools `9.15.6755` | `apps/solver/Dockerfile` pins `python:3.12-slim`. Single-process Uvicorn HTTP service on `:8000` executing CP-SAT synchronously inside FastAPI handlers. |
| **AI / LLM Provider** | Google Gemini REST API (`gemini-2.5-flash`) via raw `fetch` | `apps/server/src/services/aiConstraintService.ts` (`temperature: 0.1`, `6000ms` timeout) + regex/keyword fallback (`deterministicParseRule`). Live `.env` `GEMINI_API_KEY` returns `403 PERMISSION_DENIED` ("Your API key was reported as leaked"). |
| **Auth Method** | Argon2id + JWT Access + Rotating Refresh Tokens | `argon2 ^0.45.2` (`m=65536, t=3, p=4`), `jsonwebtoken ^9.0.3` (15m TTL in dual cookies `accessToken` + `jwt` or `Authorization: Bearer`), SHA-256 hashed 7d `RefreshToken` (`path: '/api/auth/refresh'`) with atomic reuse detection. |
| **Exports & Uploads** | `pdfkit ^0.20.2`, custom CSV serializer, `multer ^2.5.0` (memoryStorage) | No Excel (`.xlsx`) generator (`exceljs` is absent). Institutional logos are Base64-encoded client-side and stored inline in MongoDB (`institutions.logoUrl`). |
| **Deployment** | Docker Compose (`docker-compose.yml`, `docker-compose.prod.yml`), Nginx (`apps/client/nginx.conf`) | `docker-compose.prod.yml:63-64` provides hardcoded fallback JWT secrets; solver container runs as `root` without CPU/memory limits; Express omits `trust proxy` despite Nginx `X-Forwarded-For`. |
| **Config & Secrets** | `dotenv` (CWD then monorepo root `.env`) + `validateEnv()` (`packages/shared-types/src/env.ts`) | `apps/server/src/index.ts:9-14` fails fast via Zod; `apps/solver` performs zero startup env validation. Sample secret `super_secret_chronos_key_2026` remains present in `HEAD` inside `docs/audit/backend/01-summary.md:29`, `05-security.md:98`, and `11-fix-plan.md:36` (originally from `build.md` commit `b9b77eb`). |

---

## 2. Architecture Overview & Request Flows

### 2.1 Monorepo Module Map

```mermaid
flowchart LR
    Client["apps/client<br/>React 19 + Vite :5173<br/>(Nginx :80 in prod)"]
    Shared["packages/shared-types<br/>Zod DTOs & EnvConfig"]
    Server["apps/server<br/>Express 4 + TS :5000<br/>TenantContext + Mongoose"]
    Solver["apps/solver<br/>FastAPI + OR-Tools CP-SAT :8000"]
    Mongo[("MongoDB 8.3.2 :27017<br/>16 Collections")]
    Gemini["Google Gemini API<br/>gemini-2.5-flash"]

    Client -- "/api/* (HTTP + httpOnly Cookies)" --> Server
    Server -- "Mongoose ODM (AsyncLocalStorage tenantId)" --> Mongo
    Server -- "Synchronous POST /solve (fetch)" --> Solver
    Server -- "POST generateContent (fetch 6s timeout)" --> Gemini
    Shared -. "Compile-time & runtime Zod contracts" .-> Client
    Shared -. "Compile-time & runtime Zod contracts" .-> Server
```

- **`packages/shared-types/src/`**: Shared Zod schemas and inferred TypeScript types (`env.ts`, `timeConfig.ts`, `institution.ts`, `user.ts`, `department.ts`, `cohort.ts`, `venue.ts`, `educator.ts`, `course.ts`, `hodRule.ts`, `timetable.ts`, `solvePayload.ts`, `auditLog.ts`, `feasibility.ts`).
- **`apps/server/src/`**:
  - `app.ts` & `index.ts`: Express factory (`helmet`, single-origin `cors`, `express.json({ limit: '10mb' })`, `cookieParser`, `X-Request-Id` logging middleware, RFC 7807 error handler) and MongoDB startup (`mongoose.connect` with driver default pool settings). Note: `GET /` advertises `docs: '/api/docs'`, which returns `404`.
  - `tenancy/tenantContext.ts` & `plugins/tenantScopingPlugin.ts`: Fail-closed `AsyncLocalStorage` tenant scoping injecting `institutionId` into Mongoose `find`/`findOne`/`update`/`delete`/`aggregate`/`validate`/`save`/`insertMany` hooks.
  - `middleware/`: `auth.ts` (`authenticate`, `requireRole`, `requireDepartmentScope`), `rateLimiters.ts` (applied only to `/api/auth/login`, `/api/auth/signup`, `/api/auth/invite`, `/api/import/csv/:entityType`), `asyncHandler.ts`.
  - `models/`: 16 Mongoose models (`Institution`, `User`, `RefreshToken`, `Department`, `Program`, `Cohort`, `StudentGroup`, `VenueType`, `Venue`, `Educator`, `Course`, `ElectiveBasket`, `CourseOffering`, `DynamicHODRule`, `Timetable`, `AuditLog`).
  - `controllers/` & `routes/`: 7 unversioned route modules under `/api/*` (`authRoutes`, `onboardingRoutes`, `importRoutes`, `timetableRoutes`, `exportRoutes`, `demoRoutes`, `academicRoutes`).
  - `services/aiConstraintService.ts`: Natural-language HOD rule parser (`deterministicParseRule` + `callGeminiValidation` + `validateAndTranslateConstraint`).
  - `solver/`: `solveRequestBuilder.ts` (`buildSolveRequest`) and `timetableSolverAdapter.ts` (`dispatchSolveRequest`, `solveAndPersistTimetable`).
  - `utils/`: `crypto.ts`, `auditLogger.ts`, `csvParser.ts`, `feasibilityEngine.ts`, `timeConfigValidator.ts`, `logger.ts` (key-redacting text logger via `console.log`/`warn`/`error`).
- **`apps/solver/`**: `main.py` (FastAPI endpoints `/`, `/health`, `/solve`), `models.py` (Pydantic v2 DTOs), `solver_engine.py` (`SolverEngine` constructing OR-Tools CP-SAT boolean models and extracting assumption-literal MUS explanations).

### 2.2 Detailed Request Flows

#### (a) Timetable Generation (`POST /api/timetables/solve`)
1. Client (`SolverExecutionModal.tsx:76-84` or `WorkspacePage.tsx`) sends `POST /api/timetables/solve` with `{ academicYear, term, timeLimitSeconds, searchWorkers, softConstraintWeights }`.
2. `authenticate` (`auth.ts:15-70`) verifies the JWT cookie/header and binds `TenantContext`; `requireRole('ADMIN', 'COORDINATOR')` authorizes access; `controller.solve` (`timetableController.ts:81-168`) runs synchronously inside the HTTP request handler.
3. `buildSolveRequest` (`solveRequestBuilder.ts:40-196`) runs `Institution.findById` plus 8 concurrent Mongoose queries (`Cohort`, `StudentGroup`, `Educator`, `Venue`, `Course`, `CourseOffering`, `ElectiveBasket`, active `DynamicHODRule[]`) and validates against `SolveRequestPayloadSchema`.
4. `dispatchSolveRequest` (`timetableSolverAdapter.ts:47-107`) issues a blocking `fetch` POST to `${SOLVER_URL}/solve` with timeout `(timeLimitSeconds + 10) * 1000` ms and `maxRetries = 2` (retrying 5xx responses without an idempotency key).
5. FastAPI (`main.py:55-75`) runs `SolverEngine(payload).solve()` (`solver_engine.py:100-109`), which calls `gc.disable()` globally across the Python process, validates 3 quick pre-checks (venue suitability, break straddling, educator weekly cap), constructs `NewBoolVar` decision variables `x_vars[(offering_id, k, venue_id, day, slot)]`, registers `AddAssumptions`, and executes `CpSolver.Solve(model)`.
6. If `INFEASIBLE`, Express throws `SolverInfeasibleError` -> `422` without saving. If `TIMEOUT` or `AbortError`, Express throws `SolverTimeoutError` -> `504` without saving (while the Python solver continues running to completion in `:8000`!). On `OPTIMAL`/`FEASIBLE`, `solveAndPersistTimetable` (`timetableSolverAdapter.ts:177-204`) queries the max `version`, inserts a `Timetable` (`status: 'DRAFT'`, embedded `sessions[]`), `populateTimetableDoc` (`timetableController.ts:19-73`) runs 4 `$in` lookups, `recordAuditLog` writes `SOLVE_TRIGGERED`, and Express returns `201`.

#### (b) Adding a HOD Constraint (`POST /api/rules/ai-assist`, `POST /api/academic/rules/ai-assist`, `POST /api/rules`)
1. Structured creation (`POST /api/rules`) enforces `requireDepartmentScope()`, validates `DynamicHODRuleSchema`, checks `targetDay` and `checkIntervalBreakStraddle`, persists `DynamicHODRule`, and records `RULE_CREATED`.
2. AI-assisted creation (`POST /api/rules/ai-assist` and alias `POST /api/academic/rules/ai-assist`, `academicRoutes.ts:94-95`) omits `requireDepartmentScope()` and rate limiting. `academicController.aiAssistRule` (`1733-1797`) calls `validateAndTranslateConstraint(prompt, institutionId, departmentId || req.user?.departmentId)` (`aiConstraintService.ts:339-614`).
3. `validateAndTranslateConstraint` loads 6 institution collections (`Institution`, `Department`, `Educator`, `Course`, `CourseOffering` populated, active `DynamicHODRule`), runs `deterministicParseRule` (`78-224`), and calls `callGeminiValidation` (`229-330`) with raw `prompt` interpolated directly into the user message (`279`) at `temperature: 0.1`.
4. Any non-2xx Gemini response (live observed: `403` leaked key), network timeout, or JSON error is logged and silently ignored in favor of `deterministicParseRule`. No Zod schema validates the LLM JSON response, and `aiConstraintService.ts:469-478` silently binds `CONTIGUOUS_BLOCK` without a recognized course name to `offerings[0]`.
5. After deterministic day/break/entity/contradiction checks (with no solver feasibility dry-run), `validateAndTranslateConstraint` itself persists `DynamicHODRule.create(...)` (`586-600`) without saving the original prompt, raw AI output, prompt version, or model metadata; `aiAssistRule` then writes `AuditLog` and returns `201`.

#### (c) Settings Update (`PATCH /api/institution` & `PUT /api/institution`)
1. `SettingsPage.tsx` submits profile fields (`PATCH /api/institution`, `SettingsPage.tsx:333`) or time structure (`PATCH /api/institution`, `SettingsPage.tsx:371`) with `ADMIN` role.
2. Unlike `onboardingController.saveOnboardingStep` (`onboardingController.ts:97`, which checks `TimeConfigSchema.safeParse`), `academicController.updateInstitution` (`academicController.ts:1827-1878`) performs **no Zod validation** and **never calls `timeConfigValidator.ts`**. It copies `name`, `code`, `logoUrl`, `address`, `timezone`, `academicYear`, `term`, `timeConfig`, `terminology`, `signatories` directly onto the Mongoose document and calls `institution.save()`.
3. Because `Institution.ts:27-48` defines `TimeConfigSchema` without `min`/`max`/regex/cross-field validators, invalid values (`days: [99, 99]`, `dayStart: "bad"`, `slotMinutes: -10`, `slotsPerDay: -3`, `afterSlot: 99`, `minutes: -5`) return `200 OK` and persist directly to MongoDB. No `ETag`/`If-Match` concurrency check or `AuditLog` entry is emitted.

#### (d) Logo Upload (`SettingsPage.tsx` -> `PATCH /api/institution`)
1. `SettingsPage.tsx:292-319` (`handleLogoUpload`) enforces a client-side 2 MB (`2 * 1024 * 1024` bytes) and `file.type` check, converts the file via `FileReader.readAsDataURL`, and includes the Base64 data URL string in `{ logoUrl }` sent to `PATCH /api/institution`.
2. Express (`app.ts:77`) parses JSON bodies up to `10mb` and stores `logoUrl` inline in MongoDB `institutions.logoUrl` with zero magic-byte verification, zero raster re-encoding/resizing, zero SVG script sanitization (verified storing `<svg><script>alert(1)</script></svg>` via `200 OK`), and no external object/file storage.
3. During PDF export (`exportController.ts:238-249`), `logoUrl.replace(/^data:image\/\w+;base64,/, '')` fails to strip `data:image/svg+xml;base64,` (and ignores `https://` URLs), silently catching the error inside `try/catch`.

#### (e) Export to PDF / CSV / JSON (`GET /api/exports/*` & client `exportEngine.ts`)
1. All four server export routes (`exportWallChartsPdf`, `exportMasterCsv`, `exportCohortCsv`, `exportJson`) call `resolveExportData(timetableId, institutionId)` (`exportController.ts:87-158`), which loads `Timetable`, `Institution`, `$in` `Course`/`Educator`/`Venue`, plus full-institution `Cohort.find()`, `Department.find()`, and `DynamicHODRule.find()` unconditionally.
2. **PDF (`GET /api/exports/pdf/wall-charts`)**: Synchronously generates A4 landscape pages on the Node event loop using `new PDFDocument({ size: 'A4', layout: 'landscape', bufferPages: true })` (`exportController.ts:202-215`) piped to `res` (`bufferPages: true` holds all page buffers in RAM until `doc.end()`).
3. **CSV (`GET /api/exports/csv/master`, `GET /api/exports/csv/cohort/:cohortId`)**: Escapes quotes via `csvEscape` (`exportController.ts:82-85`) without neutralizing spreadsheet formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`), enabling CSV formula injection.
4. **JSON (`GET /api/exports/json`)**: Builds a full in-memory object and sends `JSON.stringify(payload, null, 2)` (`exportController.ts:938`), not a stream.
5. **Excel (`.xlsx`) Gap**: No server or client `.xlsx` library (`exceljs` is absent) exists; `MultiClassExportBar.tsx:176, 354` labels the CSV download as `Master Excel (CSV)` / `EXCEL`.

---

## 3. Current Data Model (Mermaid ERD)

All 16 collections live in one MongoDB database (`chronosai_dev`), logically partitioned by `institutionId` (`ObjectId` ref `Institution`). Relational integrity (`ON DELETE` cascades, slot-level non-overlap) is NOT enforced by MongoDB; constraints exist only in Mongoose validators and controller logic.

```mermaid
erDiagram
    Institution ||--o{ User : "employs (institutionId)"
    Institution ||--o{ RefreshToken : "scopes (institutionId)"
    Institution ||--o{ Department : "owns (institutionId)"
    Institution ||--o{ Program : "owns (institutionId)"
    Institution ||--o{ Cohort : "owns (institutionId)"
    Institution ||--o{ StudentGroup : "owns (institutionId)"
    Institution ||--o{ VenueType : "defines (institutionId)"
    Institution ||--o{ Venue : "owns (institutionId)"
    Institution ||--o{ Educator : "owns (institutionId)"
    Institution ||--o{ Course : "owns (institutionId)"
    Institution ||--o{ ElectiveBasket : "owns (institutionId)"
    Institution ||--o{ CourseOffering : "owns (institutionId)"
    Institution ||--o{ DynamicHODRule : "owns (institutionId)"
    Institution ||--o{ Timetable : "owns (institutionId)"
    Institution ||--o{ AuditLog : "logs (institutionId)"

    User ||--o{ RefreshToken : "issues (userId)"
    User ||--o{ AuditLog : "performs (userId)"
    User |o--o{ Timetable : "publishes (publishedBy)"
    Department |o--o{ User : "scopes HOD (departmentId)"
    Department ||--o{ Program : "contains (departmentId)"
    Department ||--o{ Cohort : "contains (departmentId)"
    Department ||--o{ Educator : "houses (departmentId)"
    Department ||--o{ Course : "offers (departmentId)"
    Department ||--o{ ElectiveBasket : "manages (departmentId)"
    Department ||--o{ DynamicHODRule : "owns (departmentId)"

    Program ||--o{ Cohort : "enrolls (programId)"
    Cohort ||--o{ StudentGroup : "splits into (cohortId)"
    Cohort ||--o{ CourseOffering : "takes (cohortId)"
    StudentGroup |o--o{ CourseOffering : "takes subgroup (studentGroupId)"

    VenueType ||--o{ Venue : "categorizes (venueTypeId)"
    VenueType |o--o{ Course : "requires (requiredVenueTypeId)"
    VenueType ||--o{ CourseOffering : "requires (requiredVenueTypeId)"
    Venue |o--o{ Cohort : "home room (baseVenueId)"
    Venue |o--o{ CourseOffering : "pins (pinnedVenueId)"

    Educator ||--o{ CourseOffering : "teaches (educatorId)"
    Educator |o--o{ DynamicHODRule : "constrained by (educatorId)"
    Course ||--o{ CourseOffering : "instantiates (courseId)"
    ElectiveBasket |o--o{ CourseOffering : "groups (electiveBasketId)"
    CourseOffering |o--o{ DynamicHODRule : "constrained by (courseOfferingId)"
    Timetable ||--|{ TimetableSession : "embeds sessions[]"

    Institution {
        ObjectId _id PK
        string name "required"
        string code UK "required, uppercase"
        string slug UK "required, lowercase"
        string logoUrl "optional inline Base64"
        string address "optional"
        string timezone "default Asia/Kolkata"
        string academicYear "default 2026-2027"
        string term "enum ODD|EVEN|ANNUAL|SUMMER"
        embedded timeConfig "unvalidated Mongoose subdoc"
        embedded terminology "educator, cohort, venue"
        array signatories "role, name, title"
        string onboarding_status "enum step_1..step_8|complete"
        date onboarding_completedAt
        mixed onboarding_draftData
        boolean isDemo "default false"
        date expiresAt "TTL expireAfterSeconds=0"
        date createdAt
        date updatedAt
    }

    User {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        string email UK "unique global AND (institutionId, email)"
        string passwordHash "required Argon2id"
        string name "required"
        string role "enum ADMIN|HOD|COORDINATOR|VIEWER"
        ObjectId departmentId FK "optional"
        boolean emailVerified "default false"
        string emailVerificationToken "never generated in signup/invite"
        date emailVerificationExpires
        string passwordResetToken
        date passwordResetExpires
        date lastLoginAt
        date createdAt
        date updatedAt
    }

    RefreshToken {
        ObjectId _id PK
        ObjectId userId FK "required"
        ObjectId institutionId FK "required"
        string tokenHash UK "required SHA-256"
        date expiresAt "required TTL expireAfterSeconds=0"
        date revokedAt
        string replacedByTokenHash
        string ipAddress
        string userAgent
        date createdAt "updatedAt disabled"
    }

    Department {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        string name "required"
        string code "required unique(institutionId, code)"
        string hodName
        date createdAt
        date updatedAt
    }

    Program {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId departmentId FK "required"
        string name "required"
        string code "required unique(institutionId, code)"
        number durationYears "min 1 max 10"
        date createdAt
        date updatedAt
    }

    Cohort {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId programId FK "required"
        ObjectId departmentId FK "required"
        string code "required unique(institutionId, code)"
        string name "required"
        number academicYear "study year 1..10 (naming collision)"
        number semester "min 1 max 20"
        string section "required"
        number headcount "min 1 max 1000"
        ObjectId baseVenueId FK "optional"
        string advisorName
        date createdAt
        date updatedAt
    }

    StudentGroup {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId cohortId FK "required"
        string code "required unique(institutionId, code)"
        string name "required"
        number headcount "min 1 max 1000"
        date createdAt
        date updatedAt
    }

    VenueType {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        string code "required unique(institutionId, code)"
        string name "required"
        boolean isSpecialized "default false"
        date createdAt
        date updatedAt
    }

    Venue {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        string code "required unique(institutionId, code)"
        string name "required"
        string building "required"
        number floor "default 1"
        number capacity "min 1"
        ObjectId venueTypeId FK "required"
        array equipmentTags "string[]"
        boolean isSpare "default false"
        array unavailableSlots "day, slot[]"
        date createdAt
        date updatedAt
    }

    Educator {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        string employeeCode "required unique(institutionId, employeeCode)"
        string name "required"
        string email "required unique(institutionId, email)"
        ObjectId departmentId FK "required"
        array qualifiedCourseIds "ObjectId[]"
        number maxHoursPerDay "min 1 max 16 default 4"
        number maxHoursPerWeek "min 1 max 80 default 18"
        array unavailableSlots "day, slot[]"
        array preferredSlots "day, slot[]"
        date createdAt
        date updatedAt
    }

    Course {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId departmentId FK "required"
        string code "required unique(institutionId, code)"
        string name "required"
        string type "enum THEORY|LAB|TUTORIAL|ELECTIVE"
        number lectureHours "min 0 default 3"
        number tutorialHours "min 0 default 0"
        number practicalHours "min 0 default 0"
        ObjectId requiredVenueTypeId FK "optional"
        date createdAt
        date updatedAt
    }

    ElectiveBasket {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId departmentId FK "required"
        string code "required unique(institutionId, code)"
        string name "required"
        array courseIds "ObjectId[]"
        array cohortIds "ObjectId[]"
        date createdAt
        date updatedAt
    }

    CourseOffering {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId courseId FK "required"
        ObjectId cohortId FK "required"
        ObjectId educatorId FK "required"
        ObjectId studentGroupId FK "optional"
        ObjectId electiveBasketId FK "optional"
        number sessionsPerWeek "min 1 max 40"
        number sessionDurationSlots "min 1 max 8 default 1"
        ObjectId requiredVenueTypeId FK "required"
        ObjectId pinnedVenueId FK "optional"
        date createdAt
        date updatedAt
    }

    DynamicHODRule {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId departmentId FK "required"
        string name "required"
        string ruleType "enum CONTIGUOUS_BLOCK|TEMPORAL_BLACKOUT|WEEKLY_QUOTA|DAILY_DISPERSION|PREFERRED_TIMESLOT"
        ObjectId courseOfferingId FK "optional"
        ObjectId educatorId FK "optional"
        number targetDay "min 1 max 7"
        number targetSlot "min 0 max 15"
        number targetDuration "min 1 max 8"
        number quotaCount "min 1 max 40"
        boolean isHard "default true"
        number weight "min 1 max 100 default 100"
        boolean active "default true"
        date createdAt
        date updatedAt
    }

    Timetable {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        string academicYear "required"
        string term "unconstrained string default ODD"
        string status "enum DRAFT|PUBLISHED|ARCHIVED"
        number version "min 1 default 1"
        date publishedAt
        ObjectId publishedBy FK "optional"
        array sessions "embedded TimetableSession[]"
        embedded metrics "solverStatus, solveTimeMs, objectiveValue, gapPercent, musExplanation"
        string musExplanation "duplicate top-level field"
        array conflictingRuleIds "string[]"
        date createdAt
        date updatedAt
    }

    TimetableSession {
        ObjectId _id PK
        ObjectId courseOfferingId FK "optional"
        ObjectId courseId FK "required"
        ObjectId cohortId FK "required"
        ObjectId educatorId FK "required"
        ObjectId venueId FK "required"
        ObjectId studentGroupId FK "optional"
        number day "1..7 duplicated with dayOfWeek"
        number slot "0..15 duplicated with startSlotIndex"
        number duration "1..8 duplicated with durationSlots"
        string sessionType "enum LECTURE|TUTORIAL|PRACTICAL"
        boolean isOverridden
        string overrideReason
        array overriddenRestrictions "string[]"
        mixed overrideDetails
    }

    AuditLog {
        ObjectId _id PK
        ObjectId institutionId FK "required"
        ObjectId userId FK "required"
        string action "enum 7 audit actions"
        string resourceType "required"
        string resourceId
        mixed diff
        string ipAddress
        string userAgent
        date timestamp "default Date.now"
        date createdAt
        date updatedAt
    }
```

### Schema & Index Structural Observations
- **Duplicated Fields & Unbounded Arrays**: `TimetableSessionSchema` stores both `day`/`dayOfWeek`, `slot`/`startSlotIndex`, and `duration`/`durationSlots`; `Timetable` duplicates `musExplanation` at root and under `metrics`; `Institution.timeConfig` lacks Mongoose/Zod validation on `updateInstitution`; `Cohort.academicYear` (1-10 study year) collides semantically with `Institution.academicYear` (`"2026-2027"`). Embedding `sessions[]` inside `Timetable` precludes DB-level unique `(timetableId, educatorId, day, slot)` and `(timetableId, venueId, day, slot)` constraints and risks the 16 MB BSON cap at scale.
- **Redundant Index Overhead (`chronosai_dev`)**: Live inspection shows Mongoose field-level `index: true` builds standalone `{ institutionId: 1 }` indexes on all 15 tenant collections alongside compound `{ institutionId: 1, ... }` prefix indexes (`refreshtokens`: 7 indexes = `253,952` bytes vs `5,024` data bytes; `courseofferings`: 7 indexes = `241,664` bytes vs `15,697` data bytes; `User` maintains both `{ email: 1 }` unique and `{ institutionId: 1, email: 1 }` unique; `DynamicHODRule` builds `{ institutionId: 1, departmentId: 1 }` right alongside `{ institutionId: 1, departmentId: 1, active: 1 }`).

---

## 4. Phase 0 Empirical Baseline Measurements

### 4.1 Build, Typecheck, Lint, Test Suite & Dependency Audit

| Check Command | Status | Exact Measured Result |
| --- | --- | --- |
| `npm run typecheck` | **PASS** | `0` errors across `@chronosai/shared-types`, `@chronosai/server`, `@chronosai/client`. |
| `npm run build` | **PASS** | `shared-types` + `server` (`tsc`) + `client` (`vite build`, 2,252 modules in `7.38s`; warns on `889.21 kB` main JS chunk). |
| `npm run lint` | **FAIL** | `14` problems: `1` error (`no-extra-boolean-cast` at `apps/client/src/pages/SettingsPage.tsx:258:24`), `13` `@typescript-eslint/no-unused-vars` warnings (`HODRuleAssistant.tsx:46`, `ai-constraint-pipeline.test.ts:40`, `manual-override-and-on-the-fly.test.ts:3`, `docs/audit/backend/evidence/probe_api_runtime.ts` [5], `docs/audit/backend/evidence/probe_mongo_explain.ts` [5]). |
| `npm test` (`shared-types`) | **PASS** | `23 / 23` passed (`806ms`). |
| `npm test` (`client`) | **PASS** | `147 / 147` passed (`22.64s`). |
| `npm test` (`server`) | **PASS** | `174 / 174` passed (`19.21s` run / `101.69s` cumulative test execution across 17 files). |
| `npm test:solver` (`solver`) | **PASS** | `15 / 15` passed (`29.236s`). **Total suite: `359 / 359` passing.** |
| `npm audit --omit=dev --json` | **WARN** | `4` vulnerabilities (`2` critical: `tinypool`, `vitest`; `1` high: `zod`; `1` moderate: `@vitest/mocker`) exposed in production dependencies because root `package.json` puts test/frontend tooling (`vitest`, `jsdom`, `vite`, `react`, `tsx`) under `"dependencies"`. |

### 4.2 Solver Benchmark at Three Scale Tiers (`timeLimitSeconds=30`, `searchWorkers=4`, `randomSeed=42`)

Benchmarked on provably feasible synthetic college instances (rooms have >2x slack, educators capped at `<= 12h / 24h`, cohorts `<= 22h / 35-40 slots`) both with full soft weights (`minimizeEducatorGaps=80, balanceDailyLoad=60, honorPreferences=40`) and with soft weights zeroed (`soft=false` ablation) to isolate hard-model vs objective bottlenecks:

| Tier (`cohorts / edu / ven / off / units / hrs`) | CP-SAT Model (`vars / constraints / assumptions`) | Soft Weights | Status | Solve Time (ms) | Wall Time (ms) | Scheduled / Objective | Memory (`RSS before -> after`, `Peak WSet`) |
| --- | --- | :---: | --- | ---: | ---: | --- | --- |
| **Small** (`4 / 10 / 9 / 32 / 76 / 84`) | `15,246 / 32,911 / 92` | `On` | `FEASIBLE` | `30,485.66` | `30,562.75` | `76 / 2,640.0` | `92.76 -> 103.79 MB` (`182.73 MB` peak) |
| **Small** (`4 / 10 / 9 / 32 / 76 / 84`) | `15,246 / 32,911 / 92` | `Off` | `OPTIMAL` | `9,435.63` | `9,513.99` | `76 / 0.0` | `n/a` (ablation run) |
| **Realistic College** (`10 / 24 / 18 / 80 / 190 / 210`) | `75,284 / 159,454 / 224` | `On` | **`TIMEOUT`** | `40,669.23` | `40,731.26` | **`0 / 0.0`** | `103.82 -> 210.20 MB` (`426.75 MB` peak) |
| **Realistic College** (`10 / 24 / 18 / 80 / 190 / 210`) | `75,284 / 159,454 / 224` | `Off` | **`TIMEOUT`** | `35,407.87` | `35,480.91` | **`0 / 0.0`** | `n/a` (ablation run) |
| **Large Stress** (`24 / 54 / 40 / 192 / 456 / 504`) | `476,250 / 994,930 / 516` | `On` | **`TIMEOUT`** | **`99,195.07`** | **`99,703.60`** | **`0 / 0.0`** | `210.20 -> 900.93 MB` (**`2,256.68 MB`** peak) |
| **Large Stress** (`24 / 54 / 40 / 192 / 456 / 504`) | `476,250 / 994,930 / 516` | `Off` | **`TIMEOUT`** | **`64,429.72`** | **`64,903.56`** | **`0 / 0.0`** | `n/a` (ablation run) |

**Live Express -> `:8000` Solver HTTP Baselines (isolated, no background contention):**
- **4-cohort small feasible (`52` sessions):** `POST /api/timetables/solve` -> `201 Created` in `31,576.18 ms` / `31,578.75 ms`.
- **SISTec-R Showcase (`seed:sistec`, `2` cohorts, `60` sessions):** `POST /api/timetables/solve` -> `201 Created` in `32,002.30 ms`.
- **Demo Campus (`POST /api/demo/seed`):** `POST /api/timetables/solve` -> **`422 INFEASIBLE`** in `69.04 ms` (`27.85 ms` warm) because `demoController.ts:570-734` pins 35-40 seat labs to 60-64 student cohorts without `studentGroupId`.

**Root-Cause Solver Diagnosis:**
1. **Model Construction Blowup (~60s pure Python overhead before `CpSolver.Solve`):** At `large_stress`, `SolverEngine` allocates `476,250` boolean variables and `994,930` constraints (`~60s` in Python alone before the 30s CP-SAT timer even starts), peaking at `2,256.68 MB` working set (leaving `:8000` holding `1.74 GB` RSS across requests).
2. **Hard Model Fails Even Without Soft Objective:** Zeroing all soft weights (`soft=false`) STILL results in `TIMEOUT` (`0` sessions) on `realistic_college` (`35.41s`) and `large_stress` (`64.43s`) because: (a) indexing `X[offering, k, venue, day, slot]` introduces `k!` permutation symmetry across interchangeable weekly sessions, (b) `model.Add(sum(unit_vars) == 1).OnlyEnforceIf(a_off)` + `AddAssumptions` prevents CP-SAT from applying `AddExactlyOne` clique presolve, and (c) `solver_engine.py` uses linear sums instead of `AddAtMostOne`/`AddNoOverlap`.

### 4.3 Individual Endpoint Baseline Latencies (All 96 Express Endpoints + 3 Solver Endpoints)

Measured against a 5-tenant MongoDB database (`chronosai_phase0_verify`, 22 departments/educators and 60 audit logs in primary tenant, via compiled `dist` Express app + Supertest, plus live `:8000` HTTP):

| Endpoint | Runs | Status | p50 (ms) | p95 (ms) | max (ms) |
| --- | ---: | :---: | ---: | ---: | ---: |
| `GET /` | 20 | `200` | 4.54 | 8.14 | 36.12 |
| `GET /health` | 20 | `200` | 3.92 | 4.32 | 4.48 |
| `POST /api/auth/signup` | 5 | `201` | 138.83 | 143.78 | 204.49 |
| `POST /api/auth/login` | 5 | `200` | 145.43 | 148.15 | 151.58 |
| `GET /api/auth/me` | 20 | `200` | 11.29 | 16.26 | 22.83 |
| `GET /api/auth/users` | 20 | `200` | 11.49 | 12.74 | 22.83 |
| `POST /api/auth/invite` | 5 | `201` | 128.54 | 134.00 | 134.18 |
| `POST /api/auth/forgot-password` | 5 | `200` | 9.87 | 10.88 | 12.80 |
| `POST /api/auth/refresh` | 5 | `200` | 9.93 | 10.91 | 17.22 |
| `POST /api/auth/verify-email` | 5 | `200` | 8.22 | 8.69 | 9.54 |
| `POST /api/auth/reset-password` | 5 | `200` | 123.05 | 130.81 | 138.56 |
| `POST /api/auth/logout` | 5 | `200` | 10.43 | 11.03 | 12.81 |
| `GET /api/onboarding/state` | 20 | `200` | 8.16 | 9.49 | 11.93 |
| `PATCH /api/onboarding/step/:stepIndex` | 15 | `200` | 10.86 | 14.36 | 15.79 |
| `POST /api/onboarding/feasibility-check` | 15 | `200` | 14.08 | 15.11 | 23.91 |
| `POST /api/onboarding/complete` | 10 | `200` | 10.37 | 18.06 | 21.33 |
| `GET /api/import/templates/:entityType` | 20 | `200` | 7.13 | 11.34 | 14.10 |
| `POST /api/import/csv/:entityType` (`dryRun=true`) | 10 | `200` | 20.74 | 27.86 | 30.94 |
| `POST /api/import/csv/:entityType` (`dryRun=false`) | 5 | `200` | 20.71 | 25.80 | 27.96 |
| `GET /api/institution` | 20 | `200` | 9.99 | 13.73 | 13.74 |
| `PATCH /api/institution` | 15 | `200` | 10.82 | 12.30 | 12.82 |
| `PUT /api/institution` | 10 | `200` | 10.87 | 12.18 | 13.25 |
| `GET /api/departments` | 20 | `200` | 9.56 | 18.52 | 19.63 |
| `GET /api/departments/:id` | 20 | `200` | 6.98 | 8.06 | 9.05 |
| `POST /api/departments` | 5 | `201` | 8.32 | 10.11 | 10.49 |
| `PUT /api/departments/:id` | 5 | `200` | 10.09 | 10.83 | 12.94 |
| `DELETE /api/departments/:id` | 5 | `200` | 9.82 | 11.49 | 12.15 |
| `GET /api/programs` | 20 | `200` | 9.25 | 11.83 | 12.54 |
| `GET /api/programs/:id` | 20 | `200` | 9.36 | 10.10 | 10.14 |
| `POST /api/programs` | 5 | `201` | 11.25 | 11.58 | 13.31 |
| `PUT /api/programs/:id` | 5 | `200` | 11.12 | 11.54 | 14.03 |
| `DELETE /api/programs/:id` | 5 | `200` | 11.27 | 11.46 | 12.20 |
| `GET /api/cohorts` | 20 | `200` | 12.41 | 16.23 | 18.40 |
| `GET /api/cohorts/:id` | 20 | `200` | 8.90 | 9.60 | 11.15 |
| `POST /api/cohorts` | 5 | `201` | 12.81 | 13.63 | 18.82 |
| `PUT /api/cohorts/:id` | 5 | `200` | 10.56 | 12.00 | 13.17 |
| `DELETE /api/cohorts/:id` | 5 | `200` | 10.02 | 10.05 | 10.93 |
| `POST /api/cohorts/bulk-generate` | 5 | `201` | 17.87 | 18.28 | 18.48 |
| `GET /api/student-groups` | 20 | `200` | 8.58 | 11.44 | 11.73 |
| `GET /api/student-groups/:id` | 20 | `200` | 7.95 | 9.99 | 10.68 |
| `POST /api/student-groups` | 5 | `201` | 11.22 | 11.84 | 13.44 |
| `PUT /api/student-groups/:id` | 5 | `200` | 11.55 | 12.00 | 12.86 |
| `DELETE /api/student-groups/:id` | 5 | `200` | 10.32 | 10.43 | 12.04 |
| `GET /api/venue-types` | 20 | `200` | 8.36 | 16.54 | 19.18 |
| `GET /api/venue-types/:id` | 20 | `200` | 8.33 | 13.49 | 19.61 |
| `POST /api/venue-types` | 5 | `201` | 10.21 | 11.53 | 11.91 |
| `PUT /api/venue-types/:id` | 5 | `200` | 10.62 | 10.98 | 11.30 |
| `DELETE /api/venue-types/:id` | 5 | `200` | 8.57 | 10.02 | 11.58 |
| `GET /api/venues` | 20 | `200` | 8.89 | 12.05 | 13.12 |
| `GET /api/venues/:id` | 20 | `200` | 8.13 | 9.37 | 10.78 |
| `POST /api/venues` | 5 | `201` | 14.25 | 15.10 | 17.41 |
| `PUT /api/venues/:id` | 5 | `200` | 11.24 | 11.61 | 11.66 |
| `DELETE /api/venues/:id` | 5 | `200` | 10.78 | 11.41 | 13.39 |
| `GET /api/educators` | 20 | `200` | 10.58 | 13.56 | 15.65 |
| `GET /api/educators/:id` | 20 | `200` | 8.20 | 9.65 | 9.81 |
| `POST /api/educators` | 5 | `201` | 13.21 | 14.06 | 15.12 |
| `PUT /api/educators/:id` | 5 | `200` | 13.08 | 13.10 | 13.97 |
| `DELETE /api/educators/:id` | 5 | `200` | 10.62 | 10.89 | 11.03 |
| `GET /api/courses` | 20 | `200` | 8.27 | 11.27 | 16.48 |
| `GET /api/courses/:id` | 20 | `200` | 7.76 | 9.18 | 9.58 |
| `POST /api/courses` | 5 | `201` | 12.57 | 12.74 | 13.29 |
| `PUT /api/courses/:id` | 5 | `200` | 10.73 | 11.96 | 12.64 |
| `DELETE /api/courses/:id` | 5 | `200` | 10.60 | 11.49 | 11.58 |
| `GET /api/elective-baskets` | 20 | `200` | 7.41 | 10.63 | 10.65 |
| `GET /api/elective-baskets/:id` | 20 | `200` | 8.91 | 12.32 | 13.75 |
| `POST /api/elective-baskets` | 5 | `201` | 11.24 | 11.56 | 12.69 |
| `PUT /api/elective-baskets/:id` | 5 | `200` | 10.79 | 11.25 | 13.74 |
| `DELETE /api/elective-baskets/:id` | 5 | `200` | 9.50 | 10.06 | 10.09 |
| `GET /api/offerings` | 20 | `200` | 8.53 | 10.04 | 10.53 |
| `GET /api/offerings/:id` | 20 | `200` | 7.84 | 9.65 | 9.71 |
| `POST /api/offerings` | 5 | `201` | 12.65 | 12.73 | 13.21 |
| `PUT /api/offerings/:id` | 5 | `200` | 10.26 | 11.51 | 13.07 |
| `DELETE /api/offerings/:id` | 5 | `200` | 9.85 | 10.04 | 12.85 |
| `GET /api/rules` | 20 | `200` | 11.50 | 14.48 | 18.72 |
| `GET /api/rules/:id` | 20 | `200` | 7.26 | 10.85 | 11.62 |
| `POST /api/rules` | 5 | `201` | 11.86 | 13.35 | 21.04 |
| `PUT /api/rules/:id` | 5 | `200` | 12.38 | 13.10 | 14.20 |
| `DELETE /api/rules/:id` | 5 | `200` | 9.53 | 10.07 | 10.49 |
| `POST /api/rules/ai-assist` (deterministic) | 10 | `201` | 16.75 | 18.10 | 32.46 |
| `POST /api/rules/ai-assist` (live Gemini `403` fallback) | 1 | `201` | 454.89 | 454.89 | 454.89 |
| `POST /api/academic/rules/ai-assist` (deterministic) | 5 | `201` | 16.81 | 17.08 | 17.22 |
| `GET /api/audit-logs` (`limit=50`) | 20 | `200` | 12.23 | 14.82 | 20.63 |
| `GET /api/timetables` | 20 | `200` | 7.79 | 11.14 | 16.78 |
| `GET /api/timetables/active` | 20 | `200` | 12.23 | 14.72 | 15.68 |
| `GET /api/timetables/:id` | 20 | `200` | 11.00 | 12.28 | 12.77 |
| `POST /api/timetables/solve` (4-cohort feasible, 52 sess) | 2 | `201` | 31,576.18 | 31,578.75 | 31,578.75 |
| `PATCH /api/timetables/:id/publish` | 5 | `200` | 14.30 | 14.73 | 16.74 |
| `POST /api/timetables/:id/disrupt` (`FACULTY_ABSENCE` match) | 10 | `200` | 20.70 | 23.07 | 25.42 |
| `POST /api/timetables/:id/disrupt` (`VENUE_UNAVAILABLE` match) | 10 | `200` | 21.35 | 25.35 | 25.72 |
| `PATCH /api/timetables/:id/override` | 5 | `200` | 19.41 | 20.28 | 22.02 |
| `POST /api/timetables/:id/on-the-fly-adjustments` (`dryRun`) | 10 | `200` | 12.26 | 15.04 | 15.24 |
| `POST /api/timetables/:id/revert` | 5 | `200` | 20.35 | 20.40 | 21.68 |
| `GET /api/exports/pdf/wall-charts` | 10 | `200` | 59.58 | 137.04 | 137.44 |
| `GET /api/exports/csv/master` | 20 | `200` | 14.04 | 19.05 | 36.57 |
| `GET /api/exports/csv/cohort/:cohortId` | 20 | `200` | 14.25 | 16.07 | 16.24 |
| `GET /api/exports/json` | 20 | `200` | 14.49 | 16.56 | 20.48 |
| `POST /api/demo/seed` | 3 | `201` | 220.54 | 220.54 | 226.63 |
| `DELETE /api/demo/purge` | 3 | `200` | 233.34 | 233.34 | 233.45 |
| `POST /api/demo/cleanup` | 5 | `200` | 10.84 | 11.23 | 12.28 |
| `Solver GET /` (`:8000`) | 10 | `200` | 5.03 | 15.83 | 18.74 |
| `Solver GET /health` (`:8000`) | 10 | `200` | 3.17 | 16.06 | 16.19 |
| `Solver POST /solve` (`:8000`, small `80u/80h`) | 1 | `200` | 33,853.22 | 33,853.22 | 33,853.22 |

### 4.4 MongoDB Query Plans (`EXPLAIN executionStats`) & Slowest Queries

| Hot Query | Winning Plan Stage | Index Used | Docs / Keys Examined | Returned | In-Memory `SORT` |
| --- | --- | --- | :---: | :---: | :---: |
| `Department.find().sort({ name: 1 })` | `SORT` | `institutionId_1` | `22 / 22` | 22 | **YES** |
| `Program.find().sort({ name: 1 })` | `SORT` | `institutionId_1` | `1 / 1` | 1 | **YES** |
| `Educator.find().sort({ name: 1 })` | `SORT` | `institutionId_1` | `22 / 22` | 22 | **YES** |
| `Timetable.find().sort({ createdAt: -1 })` | `SORT` | `institutionId_1` | `2 / 2` | 2 | **YES** |
| `Timetable.findOne({ status: "PUBLISHED" }).sort(...)` | `SORT` | `institutionId_1_status_1` | `1 / 1` | 1 | **YES** |
| `Cohort.find().sort({ code: 1 })` | `FETCH` | `institutionId_1_code_1` | `12 / 12` | 12 | No |
| `AuditLog.find().sort({ timestamp: -1 }).limit(50)` | `LIMIT` | `institutionId_1_timestamp_-1` | `50 / 50` | 50 | No |

Note: Five hot list/lookup queries trigger blocking in-memory `SORT` stages after `IXSCAN` because compound sort indexes (`{ institutionId: 1, name: 1 }`, `{ institutionId: 1, createdAt: -1 }`, `{ institutionId: 1, status: 1, publishedAt: -1, version: -1 }`) do not exist.

---

## 5. Audit Findings Ranked by Severity

### Critical

1. **Synchronous Solver in HTTP Request + 476K-Variable / 995K-Constraint Model Explosion & `demo/seed` Solve Failure** (`apps/server/src/controllers/timetableController.ts:81`, `apps/server/src/solver/timetableSolverAdapter.ts:47`, `apps/solver/solver_engine.py`, `apps/server/src/controllers/demoController.ts:570-734`)
   - **Evidence:** Both `realistic_college` (`10` cohorts) and `large_stress` (`24` cohorts) `TIMEOUT` with `0` scheduled sessions even when soft objectives are disabled (`35.4s` and `64.4s`). With soft objectives on, `large_stress` builds `476,250` variables and `994,930` constraints (`~60s` Python build + `99.2s` total, `2,256.68 MB` peak working set). Express runs solves synchronously with `maxRetries = 2` on 5xx without idempotency keys; client disconnect does not cancel CP-SAT inside `:8000`. Separately, calling `POST /api/timetables/solve` on a fresh `POST /api/demo/seed` tenant fails immediately with `422 INFEASIBLE` because 8 lab/AI offerings pin 35-40 seat labs to 60-64 seat cohorts without `studentGroupId`.
   - **Expected Payoff:** Moving solves to an async worker queue (`Redis + Python worker`) with cancellation/idempotency/cache plus reformulating CP-SAT (collapsing `k` symmetry, unconditional `AddExactlyOne`/`AddAtMostOne`/`AddNoOverlap`, replacing per-`x_var` gap reification with per-slot indicator booleans, warm-start hints) will drop `realistic`/`large` solves from `TIMEOUT` to sub-10s and eliminate Express timeouts.

2. **Newly Signed-Up & Invited `ADMIN` Users Permanently Locked Out of Publishing Timetables (`403`)** (`apps/server/src/controllers/authController.ts:154, 676-686`, `apps/server/src/controllers/timetableController.ts:265-273`)
   - **Evidence:** `signup` and `invite` always set `emailVerified: false` and never generate `emailVerificationToken` anywhere outside unit tests (`auth.test.ts:402`). Meanwhile `PATCH /api/timetables/:id/publish` rejects unverified admins with `403 Email Verification Required`. Live verification confirmed a signed-up admin hits `403` with no verification flow available.
   - **Expected Payoff:** Unblocks core publish workflow for real tenants via proper verification token generation/email dispatch (or verified-domain flow).

3. **Broken Client-to-Server CSV Import Route (`404`) & Additional Client/Server Contract Mismatches** (`apps/client/src/lib/api.ts:170, 421, 424, 517`, `apps/server/src/routes/importRoutes.ts:21-28`, `apps/client/src/context/AuthContext.tsx`)
   - **Evidence:** Client calls `POST /api/import/:entityType` (reproduced `404 Cannot POST /api/import/venues`), while server mounts `POST /api/import/csv/:entityType`. Additionally, `bulkGenerateCohortsApi` expects `{ cohorts }` while server returns `{ created }`; `inviteUserApi` expects `{ inviteToken, activationUrl }` while server returns `{ debugInviteToken }`; `SettingsPage.tsx:68` initializes `term: 'Semester 1'` (outside `Institution` enum); and the client never calls `/api/auth/refresh`, causing hard `401` after 15 minutes.
   - **Expected Payoff:** Restores UI CSV import, cohort bulk-generation, user activation, and seamless session refresh without breaking existing endpoints.

4. **Broken Logout Cookie Path Leaves `RefreshToken` Active in MongoDB** (`apps/server/src/utils/crypto.ts:70-76`, `apps/server/src/controllers/authController.ts:460-479`)
   - **Evidence:** `refreshToken` cookie is scoped to `path: '/api/auth/refresh'`. When a browser calls `POST /api/auth/logout`, the cookie is omitted; live test confirmed `RefreshToken` remains unrevoked (`revokedAt: undefined`) in MongoDB for up to 7 days.
   - **Expected Payoff:** Closes post-logout session hijacking risk.

5. **Missing Input Validation (Mass Assignment) & Orphan-Creating Deletes Across Academic CRUD & Institution Settings** (`apps/server/src/controllers/academicController.ts:155..1878`)
   - **Evidence:** None of the 12 update handlers (`updateInstitution` + 11 CRUD `PUT` endpoints) validate `req.body` with Zod, and `updateInstitution` never calls `timeConfigValidator.ts`. Live probes proved `PATCH /api/institution` accepts `days: [99, 99], dayStart: "bad", slotMinutes: -10, slotsPerDay: -3, afterSlot: 99, minutes: -5` with `200 OK`, `PUT /api/educators/:id` accepts `maxHoursPerDay: 16, maxHoursPerWeek: 1` with `200 OK`, and `DELETE /api/educators/:id` deletes educators referenced by active `CourseOffering` records with `200 OK`.
   - **Expected Payoff:** Prevents corrupt schedules, negative grid bounds, and broken foreign references.

6. **Exposed Secrets (`GEMINI_API_KEY` Flagged Leaked, Hardcoded `docker-compose.prod.yml` JWT Fallbacks, Sample Secret in `HEAD`) & Root Container Execution** (`docker-compose.prod.yml:63-64`, `apps/solver/Dockerfile`, `package.json`, `docs/audit/backend/*.md`)
   - **Evidence:** `.env` `GEMINI_API_KEY` failed live probe with HTTP `403`: `"Your API key was reported as leaked"`. `docker-compose.prod.yml` defaults `JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET` to static strings instead of failing fast. `docs/audit/backend/01-summary.md:29`, `05-security.md:98`, and `11-fix-plan.md:36` still contain `super_secret_chronos_key_2026` in `HEAD`. Solver runs as `root` without memory/CPU limits, and root `package.json` puts dev/test tools under `"dependencies"` (4 vulnerabilities in `--omit=dev`).
   - **Expected Payoff:** Eliminates credential leakage, token forgery risk, and container OOM/privilege escalation.

### High

7. **Concurrent Timetable Mutations Crash with HTTP `500` (`VersionError`) & Lack `If-Match` Optimistic Concurrency** (`apps/server/src/controllers/timetableController.ts`, `apps/server/src/app.ts:132-188`)
   - **Evidence:** Running two parallel `PATCH /api/timetables/:id/override` updates on the same timetable produced `statusA: 200`, `statusB: 500` because Mongoose `__v` optimistic concurrency threw an unhandled `VersionError` (`app.ts` error mapper catches `CastError`, `ValidationError`, `11000`, not `VersionError`). Meanwhile `disrupt`, `adjustDay`, and `revert` contain N+1 queries inside session/adjustment loops (`timetableController.ts:620-629, 1239-1281, 1494-1515`), `disrupt:552` balances by session count instead of hours, `disrupt:626` checks `targetVenue.code.startsWith('LAB')`, and `revert:1527` writes an unschema'd `status` field.
   - **Expected Payoff:** Clean `409 Conflict` handling with `ETag`/`If-Match` and batched lookups eliminates `500` crashes and N+1 roundtrips.

8. **AI HOD Constraint Pipeline Lacks Injection Guard, Schema Validation, Audit Replay, Feasibility Gate, Dept Scope & Rate Limiting** (`apps/server/src/services/aiConstraintService.ts`, `apps/server/src/routes/academicRoutes.ts:94-95`)
   - **Evidence:** `POST /api/rules/ai-assist` and `/api/academic/rules/ai-assist` omit `requireDepartmentScope()` and rate limiting; live probe proved an `HOD` in CSE created a rule inside ECE (`201`) by passing a foreign `departmentId`. Raw `prompt` has no length limit or injection fencing; Gemini runs at `temperature: 0.1` with no Zod validation on LLM JSON, no retries/backoff/circuit-breaker, no prompt/output/verdict persistence, and no solver feasibility dry-run. `CONTIGUOUS_BLOCK` without a recognized course silently binds to `offerings[0]` (`aiConstraintService.ts:469-478`), while `solver_engine.py:589-619` ignores `rule.targetDay`, `rule.targetDuration`, and offerings with `sessionsPerWeek == 1` (silently ignoring day-1 lab rules like `demoController.ts:738-748`).
   - **Expected Payoff:** Prevents cross-dept authorization bypass, silent rule misbinding, and unreliable AI parsing.

9. **Standalone MongoDB Transaction Fallback Leaves Partial Signups & `HOD` Without `departmentId` Bypasses List Scoping** (`apps/server/src/controllers/authController.ts:106-119, 208-218`, `apps/server/src/controllers/academicController.ts:72, 180, 305, 931, 1130, 1254, 1381, 1559`)
   - **Evidence:** Standalone MongoDB skips transactions; if `RefreshToken.save()` fails during `signup`, compensating catch deletes `Institution` only, orphaning `User`. Separately, `get*` list controllers check `if (req.user?.role === 'HOD' && req.user.departmentId)`: an `HOD` invited without `departmentId` bypasses the department filter on list endpoints and reads all departments. Also `VIEWER` users can fetch unpublished `DRAFT` timetables via `GET /api/timetables` and `GET /api/timetables/active`.
   - **Expected Payoff:** Atomic tenant provisioning (PostgreSQL ACID or MongoDB replica set) and strict RBAC data isolation.

10. **CSV Formula Injection, Unsanitized Inline SVG/Base64 Logos & Broken PDF Logo Rendering** (`apps/server/src/controllers/exportController.ts:82-85, 238-249`, `apps/server/src/controllers/academicController.ts:1867`)
    - **Evidence:** Verified `GET /api/exports/csv/master` outputs `"Algorithms =SUM(1,1)"` unescaped. `PATCH /api/institution` accepts up to `10mb` raw strings including `<script>` SVG payloads into MongoDB, while `exportController.ts:241-246` fails on `data:image/svg+xml` and `https://` URLs.
    - **Expected Payoff:** Neutralizes spreadsheet injection and removes multi-MB untrusted blobs from `institutions`.

11. **Event-Loop Blocking Exports, Missing Excel (`.xlsx`), Unbounded Lists & Missing `trust proxy` / Compression** (`apps/server/src/controllers/exportController.ts:106-113, 202-215, 938`, `apps/server/src/app.ts`, `apps/client/nginx.conf:46-56`)
    - **Evidence:** `GET /api/timetables` returns unpaginated documents with full `sessions[]`; `resolveExportData` fetches `Cohort`, `Department`, and `DynamicHODRule` even for single-cohort CSV; PDF uses `bufferPages: true` synchronously on Node; JSON uses `JSON.stringify` in memory; no `exceljs`/`.xlsx` exporter exists; `app.ts` sets neither `compression` nor `trust proxy` (causing Nginx-proxied traffic to share one rate-limit IP bucket, while Nginx's default 60s `proxy_read_timeout` aborts long solves).
    - **Expected Payoff:** Lowers API memory/CPU usage, fixes multi-user rate limiting behind Nginx, and adds real `.xlsx` + async export caching.

### Medium

12. **`DELETE /api/demo/purge` & `POST /api/demo/cleanup` Orphan `AuditLog` Records + Unauthenticated Cleanup Endpoint** (`apps/server/src/controllers/demoController.ts:31-51`, `apps/server/src/routes/demoRoutes.ts:19`)
    - **Evidence:** `purgeDemoTenant` deletes across 15 collections and omits `AuditLog` (verified `logsBeforePurge: 1, logsAfterPurge: 1`), and `POST /api/demo/cleanup` has no auth or rate limit.
    - **Expected Payoff:** Prevents unbounded `auditlogs` growth and cleanup DoS abuse.

13. **Schema Normalization Debt, In-Memory `SORT` Plans & Redundant Indexes** (`apps/server/src/models/*`, Section 4.4)
    - **Evidence:** `timeConfig` defaults duplicated across 6 backend files; `TimetableSession` duplicates slot fields; `Timetable` duplicates `musExplanation`. Five hot queries perform in-memory `SORT` after `IXSCAN`, while redundant standalone `{ institutionId: 1 }` / `{ expiresAt: 1 }` indexes inflate index bytes to 15x-50x data bytes in `chronosai_dev`.
    - **Expected Payoff:** Eliminates `SORT` stages and trims index footprint by ~35-50%.

14. **Observability, Health Readiness, API Versioning & OpenAPI Drift** (`apps/server/src/app.ts:84-95, 111`, `apps/server/src/utils/logger.ts`)
    - **Evidence:** `/health` always returns `200` without checking MongoDB, Solver `:8000`, or Redis; `/api/docs` advertised on `GET /` returns `404`; logs are plain text rather than structured JSON; zero Prometheus/OpenTelemetry metrics; routes lack `/api/v1` versioning.
    - **Expected Payoff:** Accurate readiness gating, live OpenAPI contract, and full request-to-solver correlation.

15. **Solver `INFEASIBLE` / `UNKNOWN` Collapsing & Missing Incremental/Warm-Start Controls** (`apps/solver/solver_engine.py:826`)
    - **Evidence:** `UNKNOWN` and `MODEL_INVALID` statuses collapse into `TIMEOUT` with zero diagnostics; no warm-start (`AddHint`), `log_search_progress`, `relative_gap_limit`, or incremental re-solve exists.
    - **Expected Payoff:** Fast incremental `Resolve` iterations and accurate diagnostics.

### Low

16. **Lint Failure (`SettingsPage.tsx:258:24`), Stale Test DBs & Missing Retention/Backup Automation** (`eslint`, MongoDB, `docs/operations/backup-restore.md`)
    - **Evidence:** `npm run lint` fails (`1` error + `13` warnings). MongoDB retains 17 stale `chronosai_test_*` and `chronosai_audit_*` databases. Backup docs exist, but no automated dump/restore verification or retention purge job runs for old timetables/exports/logos.
    - **Expected Payoff:** Green CI lint gate and verified RPO/RTO compliance.

---

## 6. Key Architectural Trade-Off Decisions (For Sign-Off Before Phase 1)

1. **Database Engine: PostgreSQL 16 (Prisma / Drizzle + SQL Migrations) vs Hardening MongoDB (`8.x` Replica Set)**
   - *Options:*
     - **Option A (Recommended for Production Target):** Migrate to **PostgreSQL 16** (using Prisma or Drizzle ORM + reversible migrations, with Docker Postgres / lightweight local dev setup and an idempotent Mongo->Postgres data migration script). Enables relational `CHECK`, `NOT NULL`, `ON DELETE` foreign keys, unique slot exclusions (`(timetable_version_id, educator_id, day, slot)` and `(timetable_version_id, venue_id, day, slot)`), ACID transactions, `EXPLAIN (ANALYZE, BUFFERS)`, and clean separation of `timetable_versions`, `generation_runs`, and `timetable_slots`.
     - **Option B:** Keep **MongoDB 8.x** initialized as a single-node Replica Set (`rs0`) for transactions and extract `sessions[]` into a normalized `timetableslots` collection with unique compound indexes.
   - *Choice & Rationale:* **Recommend Option A (PostgreSQL 16 + Prisma/Drizzle)** because the domain is fundamentally relational and requires strict slot non-overlap invariants and ACID versioning, while keeping an idempotent import/compatibility layer. **Awaiting confirmation on Option A vs Option B before altering schemas.**

2. **Async Solver Job Queue: Redis 7 + Python Worker (`ARQ` / `Celery`) vs Node `BullMQ` + Python Subprocess**
   - *Options:*
     - **Option A (Recommended):** **Redis 7 + Python worker (`ARQ` or `Celery`)** inside `apps/solver` with process/cgroup memory limits, heartbeat/progress updates, and `SIGTERM`/cancellation support, paired with Express job orchestration (`POST /api/v1/timetables/solve` -> `202 Accepted` + status/SSE + SHA-256 result cache).
     - **Option B:** **BullMQ in `apps/server`** triggering Python subprocesses or HTTP requests.
   - *Choice & Rationale:* **Recommend Option A (Redis 7 + Python ARQ/Celery worker)** because OR-Tools CP-SAT consumes native C++ memory (`2.26 GB` peak observed) and requires direct OS-level worker isolation and job cancellation without tying up Node event loops. **Awaiting confirmation before implementing queue infrastructure.**

3. **Logo Storage & Export Processing**
   - *Decision:* Move logos from inline MongoDB Base64 to multipart upload (`multer` + magic-byte validation + `sharp` raster sanitization/resizing + SVG rejection or strict sanitization) stored on a managed local volume outside web root / S3 adapter, with backward-compatible migration for existing Base64 `logoUrl` records. Move large PDF/`exceljs` exports to background/cached generation keyed by timetable `version`.

4. **API Versioning & Zero-Breakage Compatibility Plan**
   - *Decision:* Introduce `/api/v1/*` routes alongside existing `/api/*` aliases (with `Deprecation` headers during transition), fix the broken `/api/import/:entityType` client mismatch by serving both `/api/v1/import/csv/:entityType` and compatibility `/api/import/:entityType`, and preserve response shapes while adding optional fields and pagination defaults.
