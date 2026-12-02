# Phase 1 Technical Design: Year-Round Timetable, Existing-Timetable Import & Skippable Teacher Accounts

**Project**: ChronosAI — Multi-Tenant Autonomous Collegiate Timetable & Disruption Operating System  
**Document**: `docs/FEATURES_DESIGN.md`  
**Date**: 2026-12-01  
**Status**: Implemented & Verified (Approved Phase 1 Design + Phases 2–6 Delivery)  
**Grounded In**: `docs/RESEARCH_CALENDAR.md` and current repository implementation (`packages/shared-types`, `apps/server`, `apps/client`, `apps/solver`)

---

## 1. Architectural Alignment & Existing Codebase Realities

### 1.1 Stack & Conventions Discovered in Repo

Every design decision below matches the actual ChronosAI v2 architecture rather than introducing foreign patterns:

| Layer | Existing Implementation | Design Constraint / Convention Preserved |
|---|---|---|
| **Schemas & DTOs** | `packages/shared-types/src/` (Zod v4) | Single canonical validation source shared by client & server |
| **Database** | MongoDB 7 + Mongoose 9 (`optimisticConcurrency: true` on `Timetable`) | Reversible `up`/`down` migrations in `apps/server/src/db/migrations/` (`SchemaMigration` tracking); MongoDB `.explain('executionStats')` verification via `scripts/probe-mongo-explain.ts` |
| **Multi-Tenancy** | `AsyncLocalStorage` (`TenantContext`) + `tenantScopingPlugin` | Fail-closed `institutionId` injection on every query, aggregate, save, and `insertMany` |
| **Auth & Security** | `httpOnly` `SameSite=Strict` JWT cookies + Argon2id (`memoryCost: 65536, timeCost: 3, parallelism: 4`) + `RefreshToken` reuse tripwire | Never return `passwordHash` or raw tokens in responses/logs; `sanitizeLogData` redaction in `apps/server/src/utils/logger.ts` |
| **API & Errors** | Versioned `/api/v1/*` (+ `/api/*` aliases), RFC 7807 Problem Details, `X-Request-Id` | All new endpoints mount under `/api/v1/*` and `/api/*` using `asyncHandler` + Zod validation |
| **Settings SSOT** | `Institution` document owns `timeConfig`, `logoUrl` (magic-byte + SVG XSS sanitized), `terminology`, `signatories`, `timezone` | Period definitions, timings, breaks, working-week rules, and logo remain exclusively in Settings (`Institution`) |
| **Solver** | Python 3.12 + FastAPI + OR-Tools CP-SAT (`apps/solver`) + `SolverJob` / `GenerationRun` / `TimetableSlot` | Already supports async jobs, SSE progress, cancellation, `warmStartSessions`, `fixedSessions`, `incrementalMode`, and MUS diagnostics |
| **Client** | React 19 + Vite 6 + Tailwind v4 + `@base-ui/react` + `DESIGN.md` tokens | Native scrolling on all pages except `LandingPage`; `>= 44px` mobile hit targets; light + dark themes; zero horizontal overflow from `1440px` down to `390px` |

### 1.2 Discrepancies & Fragile Constraints Caught Early

1. **`Educator.email` is currently mandatory & globally unique per tenant** (`apps/server/src/models/Educator.ts:50-55,95`), and `Step5Educators.tsx:99` fabricates placeholder emails (`@apextech.edu`).
   - *Design Fix*: Make `Educator.email` **optional** and replace the index with a MongoDB **partial unique index** (`{ institutionId: 1, email: 1 }`, `partialFilterExpression: { email: { $type: 'string', $gt: '' } }`). Remove synthetic placeholder email generation so skipped teachers or imported timetables without emails remain clean scheduling-only entities.
2. **Existing Signup Password Complexity Tests vs. NIST SP 800-63B** (`packages/shared-types/tests/schemas.test.ts:159-176`, `apps/server/tests/auth.test.ts:85-95`).
   - Existing tests explicitly assert that `SignupRequestSchema` enforces `PasswordComplexityRegex` (uppercase + lowercase + digit + symbol).
   - Feature 3 specifies NIST SP 800-63B rules (minimum length + common-password blocklist, **no** brittle composition rules).
   - *Design Fix*: Introduce `TeacherPasswordSchema` (NIST SP 800-63B: length `10..128`, common/breached blocklist + email/name check, spaces/Unicode allowed, **no** forced uppercase/symbol regex) for teacher setup, invite activation, and password reset without breaking existing admin `SignupRequestSchema` tests—flagging optional admin-signup harmonization for owner approval.
3. **Timezone Date-Boundary Drift (`Asia/Kolkata` UTC+05:30 vs. UTC midnight)**:
   - Storing only raw JS `Date` timestamps causes `"2026-08-15"` in IST (`2026-08-14T18:30:00Z`) to mismatch `"2026-08-15T00:00:00Z"`.
   - *Design Fix*: Store **canonical `YYYY-MM-DD` date strings** (`startDateKey`, `endDateKey`, `dateKey`) alongside **UTC-midnight normalized `Date` fields** (`startDate`, `endDate`) for indexed B-tree range queries, converting UI/input dates strictly in `Institution.timezone`.
4. **Synchronous DNS MX Check During Bulk Teacher Creation**:
   - `verifyEmail.ts` runs 3s DNS MX lookups per email; running this serially on 100 imported teachers would timeout or fail in offline campus networks.
   - *Design Fix*: Perform synchronous syntax normalization + `disposable-email-domains` check on every teacher email; make DNS MX verification bounded/concurrent (`Promise.allSettled`) and skippable via `ENABLE_DNS_MX_CHECK` in offline/airgapped deployments.

---

## 2. Deep-Module Architecture & Seams (`/codebase-design`)

Following `/codebase-design` principles, complex domain behavior sits behind narrow, testable module interfaces:

1. **`CalendarProjectionModule`** (`apps/server/src/services/calendarProjectionService.ts`)
   - **Interface**: `resolveDateRange(institutionId, { from, to, timetableId?, cohortId?, educatorId?, venueId? }): Promise<CalendarRangeProjection>`
   - **Depth**: Hides working-week parity, alternating Saturdays, half-day slot caps, Day-Order rotation arithmetic, recurring `CalendarEvent` expansion, scope precedence (`INSTITUTE > DEPARTMENT > ACADEMIC_YEAR > COHORT`), and `CalendarDayException` overlay behind one pure, cacheable read seam.
   - **Internal Seam**: `WeekMappingStrategy` (`FixedWeekdayStrategy` vs `DayOrderCycleStrategy` — two real adapters matching the two distinct institutional scheduling modes).

2. **`TeachingComplianceModule`** (`apps/server/src/services/teachingComplianceService.ts`)
   - **Interface**: `evaluateTeachingCompliance(institutionId, { academicYearId, termId?, timetableId? }): Promise<TeachingComplianceReport>`
   - **Depth**: Computes effective teaching days, lost days by event category, per-course/per-cohort/per-educator scheduled vs. required instructional hours, shortfalls against configurable regulatory thresholds (`minTeachingDays`), and ranked candidate compensatory Saturdays/off-days.

3. **`TimetableImportPipeline`** (`apps/server/src/services/importPipeline/`)
   - **External Seam (`ImportExtractor`)**:
     - `CsvExtractor` (multi-encoding detection + formula-injection neutralization)
     - `XlsxExtractor` (`exceljs` OpenXML + `mergedCells` unwrapping + formula-result extraction)
     - *(Future Seam)* `PdfOcrExtractor` (post-Phase 3, produces identical `ParsedWorkbook` intermediate structure)
   - **Deep Sub-Modules**:
     - `LayoutDetector`: deterministically identifies `FLAT_LIST | CLASS_GRID | EDUCATOR_GRID | VENUE_GRID`, axis orientation, header rows, and time/day headers, with optional strict-Zod Gemini assist (`temperature: 0`, untrusted data delimiter, deterministic fallback).
     - `EntityReconciler`: clusters name/code variants (`"Dr. A. Kumar"` / `"A Kumar"` / `"Kumar A"`) using deterministic token normalization + Jaro-Winkler/Levenshtein similarity (`>= 0.86` threshold) and outputs **merge proposals** for user confirmation.
     - `TimetableAuditEngine`: runs 5 diagnostic rule groups (Hard Conflicts, Structural Problems, Workload & Quality, Calendar Fit, Data Quality) returning exact source cell coordinates, severity, plain-English reason, and suggested fix.
     - `ImportCommitService`: executes transactional commit + writes `createdEntityLedger` + supports `rollbackImportSession(sessionId)` to restore prior state cleanly.

4. **`TeacherProvisioningModule`** (`apps/server/src/services/teacherAccountService.ts`)
   - **Interface**: `provisionTeacherAccounts(institutionId, actorUserId, entries, mode): Promise<ProvisioningResult>`
   - **Depth**: Separates `Educator` scheduling records from `User` login accounts, enforces NIST SP 800-63B password validation, generates CSPRNG temporary passwords (one-time plaintext return + immediate memory wipe), hashes via Argon2id, enforces RBAC and tenant scoping, and emits redacted `AuditLog` entries.

---

## 3. Data Model (1.1)

### 3.1 Entity-Relationship Diagram (Mermaid)

```mermaid
erDiagram
    Institution ||--o{ AcademicYear : owns
    Institution ||--o{ Term : owns
    Institution ||--o{ CalendarEvent : schedules
    Institution ||--o{ Educator : employs
    Institution ||--o{ User : authenticates
    Institution ||--o{ Timetable : publishes
    Institution ||--o{ ImportSession : tracks
    Institution ||--o{ AuditLog : records

    AcademicYear ||--o{ Term : contains
    AcademicYear ||--o{ CalendarEvent : scopes
    Term ||--o{ CalendarEvent : scopes
    Term ||--o| Timetable : activeTimetable

    Timetable ||--o{ TimetableSlot : materializes
    Timetable ||--o{ CalendarDayException : overlays
    ImportSession ||--o| Timetable : produces
    ImportSession ||--o{ ImportIssue : flags

    Department ||--o{ Educator : houses
    Department ||--o{ User : scopesHOD
    Educator ||--o| User : optionalAccount
    Educator ||--o{ CourseOffering : teaches
    Educator ||--o{ CalendarDayException : substitutedIn

    CalendarEvent ||--o{ CalendarDayException : triggers
    Cohort ||--o{ TimetableSlot : attends
    Venue ||--o{ TimetableSlot : hosts
    CourseOffering ||--o{ TimetableSlot : schedules
```

### 3.2 Schema Extensions & New Collections

#### A. `Institution` Settings Extension (`WorkingWeekConfig`)

Keep `Institution.timeConfig` (`days`, `dayStart`, `slotMinutes`, `slotsPerDay`, `breaks`) untouched for 100% solver and test compatibility. Add an adjacent `workingWeekConfig` subdocument:

```typescript
workingWeekConfig: {
  workingDays: number[];                // Mirrors timeConfig.days by default, e.g. [1..5] or [1..6]
  halfDays: Array<{
    day: number;                        // 1..7 (e.g. 6 = Saturday)
    maxSlotCount: number;               // e.g. 4 periods instead of slotsPerDay=6
    label?: string;                     // e.g. "Saturday Half-Day"
  }>;
  alternatingWeeks: {
    enabled: boolean;                   // default: false
    affectedDay: number;                // typically 6 (Saturday)
    pattern: 'NONE' | 'ODD_WEEKS_WORKING' | 'EVEN_WEEKS_WORKING' | 'FIRST_THIRD_WORKING' | 'SECOND_FOURTH_OFF';
    anchorDateKey?: string;             // YYYY-MM-DD for ISO-week parity reference
  };
  dayOrderMode: boolean;                // default: false (opt-in cyclical Day 1..K)
  dayOrderCount: number;                // default: workingDays.length (e.g. 5 or 6)
  regulatoryPreset: 'UGC_AICTE_INDIA' | 'US_CREDIT_HOUR' | 'ECTS_EUROPE' | 'CUSTOM';
  halfDayTeachingWeight: number;        // 0.5 or 1.0 (default: 1.0)
}
```

#### B. `AcademicYear` & `Term`

- **`AcademicYear`** (`academicyears` collection):
  - Fields: `institutionId` (`ObjectId`, ref `Institution`), `name` (`string`, e.g. `"2026-2027"`), `startDate` (`Date`, UTC 00:00), `endDate` (`Date`, UTC 00:00), `startDateKey` (`YYYY-MM-DD`), `endDateKey` (`YYYY-MM-DD`), `status` (`'DRAFT' | 'ACTIVE' | 'ARCHIVED'`), `minTeachingDays` (`number`, default `180`, min `1`, max `366`), `regulatoryPreset` (`string`), `_migrated0004?` (`boolean`).
  - Optimistic Locking: `optimisticConcurrency: true`.
  - Indexes:
    - `{ institutionId: 1, name: 1 }` (`unique: true`)
    - `{ institutionId: 1, status: 1 }` (`unique: true`, `partialFilterExpression: { status: 'ACTIVE' }`) — **guarantees at DB level at most one `ACTIVE` year per institute**.
    - `{ institutionId: 1, startDate: 1, endDate: 1 }`

- **`Term`** (`terms` collection):
  - Fields: `institutionId` (`ObjectId`), `academicYearId` (`ObjectId`, ref `AcademicYear`), `name` (`string`, e.g. `"Odd Semester 2026"`), `code` (`string`, e.g. `"ODD-2026"`), `type` (`'ODD' | 'EVEN' | 'ANNUAL' | 'SUMMER' | 'TRIMESTER'`), `startDate` (`Date`), `endDate` (`Date`), `startDateKey` (`YYYY-MM-DD`), `endDateKey` (`YYYY-MM-DD`), `status` (`'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED'`), `minTeachingDays` (`number`, default `90`), `minTeachingWeeks` (`number`, default `15`), `activeTimetableId` (`ObjectId?`, ref `Timetable`), `dayOrderStartIndex` (`number`, default `1`).
  - Validation Invariant: `Term.startDate >= AcademicYear.startDate` and `Term.endDate <= AcademicYear.endDate`; **zero date-range overlaps** among non-archived terms within the same `institutionId` + `academicYearId` (enforced inside write transaction/controller).
  - Indexes:
    - `{ institutionId: 1, academicYearId: 1, code: 1 }` (`unique: true`)
    - `{ institutionId: 1, academicYearId: 1, startDate: 1, endDate: 1 }`

#### C. `CalendarEvent`

- Collection: `calendarevents`
- Fields:
  - `institutionId`: `ObjectId`
  - `academicYearId`: `ObjectId` (ref `AcademicYear`)
  - `termId`: `ObjectId?` (ref `Term`)
  - `title`: `string` (`2..140` chars)
  - `description`: `string?` (`max 500`)
  - `type`: `'HOLIDAY' | 'RESTRICTED_HOLIDAY' | 'EXAM' | 'VACATION' | 'INSTITUTE_EVENT' | 'WORKING_DAY_OVERRIDE' | 'COMPENSATORY_DAY'`
  - `startDate` / `endDate`: `Date` (UTC midnight)
  - `startDateKey` / `endDateKey`: `string` (`YYYY-MM-DD`, indexed/display canonical date)
  - `affectsTeaching`: `boolean` (defaults: `true` for `HOLIDAY`, `EXAM`, `VACATION`; `false` for `RESTRICTED_HOLIDAY`; `true` for `COMPENSATORY_DAY` / `WORKING_DAY_OVERRIDE`)
  - `scope`: `'INSTITUTE' | 'DEPARTMENT' | 'ACADEMIC_YEAR' | 'COHORT'` (default `'INSTITUTE'`)
  - `scopeIds`: `ObjectId[]` (empty when `'INSTITUTE'`)
  - `recurrence`: `{ freq: 'NONE' | 'WEEKLY' | 'MONTHLY_NTH_WEEKDAY' | 'YEARLY_FIXED'; interval?: number; byWeekDay?: number[]; nth?: number; untilDateKey?: string; exDates?: string[] }`
  - `overrideConfig?`: `{ followDayOfWeek?: number; followDayOrder?: number; maxSlotCount?: number; blackoutVenues?: boolean; blackoutEducators?: boolean }` (used when `type` is `COMPENSATORY_DAY`, `WORKING_DAY_OVERRIDE`, or `EXAM`)
  - `source`: `'MANUAL' | 'IMPORT' | 'SUGGESTED'`
  - `confirmationStatus`: `'CONFIRMED' | 'PENDING_REVIEW'` (auto-suggested items remain `'PENDING_REVIEW'` and are ignored by schedule projection until admin confirms!)
  - `isLunarTentative`: `boolean` (default `false`; surfaces UI warning for Eid/Diwali/Holi date verification)
  - `importBatchId?`: `string`
  - `createdBy`: `ObjectId` (ref `User`)
- Optimistic Locking: `optimisticConcurrency: true`.
- Indexes:
  - `{ institutionId: 1, academicYearId: 1, startDate: 1, endDate: 1 }` (primary range lookup)
  - `{ institutionId: 1, confirmationStatus: 1, type: 1, startDate: 1 }`
  - `{ institutionId: 1, 'recurrence.freq': 1, academicYearId: 1 }`

#### D. Year Timetable Instance Model (`CalendarDayException` vs. Projection)

- **Design Choice — Base Weekly Timetable + On-Demand Date Projection + Sparse Exceptions**:
  - ChronosAI's CP-SAT solver outputs a compact weekly matrix (`Timetable` + `TimetableSlot` docs).
  - Instead of pre-expanding 180–220 days into MongoDB (`40 cohorts × 30 weekly sessions × 180 days = 216,000 rows per timetable`), the calendar engine **projects** the base weekly timetable across any requested `[from, to]` range in memory (~5–15ms) and merges sparse `CalendarDayException` overrides.
  - **Why this wins**:
    1. Adding/deleting a holiday touches **1 document** (`CalendarEvent`) and immediately updates every date in the year view and teaching-days counter—zero 5,000-row batch updates.
    2. Base weekly timetable edits or re-solves automatically propagate to future dates without invalidating/rewriting thousands of materialized rows.
    3. Zero duplicate data between Timetable and Calendar.
  - **Where this model stops scaling (and mitigation)**:
    1. *Large single-query horizons with >10,000 ad-hoc daily exceptions* (e.g., an enterprise multi-campus tenant after years of daily individual overrides) → mitigate by bounding queries to `[AcademicYear.startDate, AcademicYear.endDate]` (max 366 days), indexing `CalendarDayException` by `(institutionId, timetableId, date)`, and caching computed month/year summaries in Redis (`cal:year:{instId}:{yearId}:v{epoch}`) invalidated via a monotonic `calendarCacheVersion` counter per tenant.
    2. *Historical regulatory snapshots*: Once a `Term` transitions to `COMPLETED`/`ARCHIVED`, store an immutable `complianceSnapshot` JSON summary on `Term` so historical reports remain reproducible even if base courses change later.

- **`CalendarDayException`** (`calendardayexceptions` collection):
  - Fields: `institutionId`, `academicYearId`, `termId`, `timetableId` (`ObjectId`), `date` (`Date`, UTC midnight), `dateKey` (`YYYY-MM-DD`), `action` (`'CANCELLED' | 'RESCHEDULED' | 'SUBSTITUTED' | 'COMPENSATORY_ADD'`), `baseSessionId?` (`ObjectId`), `courseOfferingId?`, `courseId?`, `cohortId?`, `educatorId?`, `venueId?`, `studentGroupId?`, `startSlotIndex?`, `durationSlots?`, `sessionType?`, `reason` (`string`), `calendarEventId?` (`ObjectId`), `createdBy` (`ObjectId`).
  - Indexes:
    - `{ institutionId: 1, timetableId: 1, date: 1 }`
    - `{ institutionId: 1, educatorId: 1, date: 1 }` (powers future Teacher App `"my dated timetable"` in O(log N)!)
    - `{ institutionId: 1, cohortId: 1, date: 1 }`
    - `{ institutionId: 1, timetableId: 1, dateKey: 1, baseSessionId: 1 }` (`unique: true`, `partialFilterExpression: { baseSessionId: { $type: 'objectId' } }`)

#### E. `Educator` & `User` Separation (Teacher Accounts + Future Teacher App Readiness)

- **`Educator` Updates** (`apps/server/src/models/Educator.ts`):
  - `email`: **change `required: true` → `required: false`**, trim/lowercase if non-empty.
  - `userId`: optional `ObjectId` ref `'User'` (null/absent when teacher account creation is skipped).
  - `sourceImportSessionId`: optional `ObjectId` ref `'ImportSession'`.
  - Indexes:
    - Keep `{ institutionId: 1, employeeCode: 1 }` (`unique: true`).
    - Drop old `{ institutionId: 1, email: 1 }` strict unique index; replace with partial unique index `{ institutionId: 1, email: 1 }` where `email: { $type: 'string', $gt: '' }`.
    - Add partial unique index `{ institutionId: 1, userId: 1 }` where `userId: { $type: 'objectId' }`.

- **`User` Updates** (`apps/server/src/models/User.ts` & `packages/shared-types/src/user.ts`):
  - Extend `UserRoleSchema` to: `z.enum(['ADMIN', 'HOD', 'COORDINATOR', 'TEACHER', 'VIEWER'])`.
  - Add fields:
    - `educatorId`: optional `ObjectId` ref `'Educator'`
    - `status`: `'ACTIVE' | 'INVITED' | 'SUSPENDED' | 'DISABLED'` (default `'ACTIVE'`)
    - `mustChangePassword`: `boolean` (default `false`; set `true` for admin-created / temp-password teacher accounts)
    - `invitedBy`: optional `ObjectId` ref `'User'`
    - `invitedAt`: `Date?`
    - `passwordChangedAt`: `Date?`
    - `failedLoginAttempts`: `number` (default `0`)
    - `lockedUntil`: `Date?`
  - Indexes:
    - Partial unique index `{ institutionId: 1, educatorId: 1 }` where `educatorId: { $type: 'objectId' }` (enforces 1:1 link within tenant).
    - `{ institutionId: 1, status: 1, role: 1 }`
  - Token Payload (`AccessTokenPayload`): include `educatorId?: string` and `mustChangePassword?: boolean` so `/api/v1/teacher/me/*` guards enforce strict self-scoping without extra DB roundtrips.

#### F. `ImportSession`, `ImportIssue`, and `Timetable` Traceability

- **`ImportSession`** (`importsessions` collection):
  - Fields: `institutionId`, `uploadedBy` (`ObjectId` ref `'User'`), `originalFilename`, `mimeType`, `fileSizeBytes`, `fileSha256` (`string`), `storagePath` (`string?`, stored outside web root in `IMPORT_STORAGE_DIR`), `retentionExpiresAt` (`Date`), `status` (`'UPLOADED' | 'PROCESSING' | 'MAPPED' | 'RECONCILED' | 'AUDITED' | 'COMMITTED' | 'ROLLED_BACK' | 'CANCELLED' | 'FAILED'`), `progress` (`0..100`), `detectedLayout` (`'FLAT_LIST' | 'CLASS_GRID' | 'EDUCATOR_GRID' | 'VENUE_GRID' | 'UNKNOWN'`), `sheetMetadata` (`[{ name, rowCount, colCount, mergedCount }]`), `mappingConfig` (`Schema.Types.Mixed`), `aiAssisted` (`boolean`), `proposedTimeConfig` (`Schema.Types.Mixed`), `entityReconciliation` (`{ cohorts, educators, courses, venues }`), `parsedPreviewStats` (`{ totalSlots, distinctCohorts, distinctEducators, distinctRooms }`), `auditSummary` (`{ score, errors, warnings, infos, blocked }`), `committedTimetableId` (`ObjectId?`), `createdEntityLedger` (`{ departmentIds, programIds, cohortIds, venueTypeIds, venueIds, educatorIds, courseIds, offeringIds, timetableId }`), `previousInstitutionSnapshot` (`Schema.Types.Mixed`), `errorDetail` (`string?`).
  - Indexes:
    - `{ institutionId: 1, createdAt: -1 }`
    - `{ institutionId: 1, fileSha256: 1, status: 1 }` (idempotent re-upload detection)
    - `{ retentionExpiresAt: 1 }` (for retention cleanup script)

- **`ImportIssue`** (`importissues` collection):
  - Fields: `institutionId`, `importSessionId` (`ObjectId` ref `ImportSession`), `severity` (`'ERROR' | 'WARNING' | 'INFO'`), `category` (`'HARD_CONFLICT' | 'STRUCTURAL' | 'WORKLOAD_QUALITY' | 'CALENDAR_FIT' | 'DATA_QUALITY'`), `code` (`string`), `location` (`{ sheet?: string; row?: number; col?: number; cellRef?: string; rawValue?: string }`), `message` (`string`), `suggestedFix` (`{ action: string; label: string; patch?: Record<string, any> }?`), `resolutionStatus` (`'OPEN' | 'FIXED_INLINE' | 'SUGGESTION_ACCEPTED' | 'IGNORED' | 'RESOLVED_BY_SOLVER'`), `ignoredReason` (`string?`), `resolvedBy` (`ObjectId?`), `resolvedAt` (`Date?`).
  - Indexes:
    - `{ institutionId: 1, importSessionId: 1, severity: 1, resolutionStatus: 1 }`
    - `{ institutionId: 1, importSessionId: 1, category: 1 }`

- **`Timetable` Updates**:
  - Add `origin: 'SOLVER' | 'IMPORT' | 'MANUAL'` (default `'SOLVER'`).
  - Add `importSessionId?: ObjectId` (ref `'ImportSession'`).
  - Add `academicYearId?: ObjectId` and `termId?: ObjectId` (optional backward-compatible refs alongside string `academicYear`/`term`).

- **`AuditLog` Action Enum Extension**:
  - Extend `AuditActionSchema` (`packages/shared-types/src/auditLog.ts`) and `AuditLogSchema` (`apps/server/src/models/AuditLog.ts`) with:
    `ACADEMIC_YEAR_SAVED`, `CALENDAR_EVENT_CHANGED`, `CALENDAR_IMPORTED`, `IMPORT_STARTED`, `IMPORT_COMMITTED`, `IMPORT_ROLLED_BACK`, `TEACHER_ACCOUNT_CREATED`, `TEACHER_PASSWORD_RESET`, `USER_ROLE_CHANGED`.

#### G. Teaching-Day & Teaching-Hour Counters

- **Dynamic Computation (Derived via `TeachingComplianceModule`)**:
  - For any `Term` (or full `AcademicYear`):
    - **Effective Teaching Days**: Sum over `[term.startDate, term.endDate]` of `workingDays` minus teaching-affecting `HOLIDAY`, `VACATION`, `EXAM`, and `INSTITUTE_EVENT` days, plus `COMPENSATORY_DAY` / `WORKING_DAY_OVERRIDE` days (weighted by `workingWeekConfig.halfDayTeachingWeight` on configured half-days).
    - **Per-CourseOffering / Subject Hours**:
      - `weeklyTargetHours = CourseOffering.sessionsPerWeek * CourseOffering.sessionDurationSlots * (timeConfig.slotMinutes / 60)` (or curriculum hours `lectureHours + tutorialHours + practicalHours`).
      - `requiredTermHours = Course.requiredTermHoursOverride ?? weeklyTargetHours * Term.minTeachingWeeks`.
      - `scheduledTermHours` = sum of hours from every projected session across effective teaching days (accounting for weekday/day-order mapping, compensatory days, and `CalendarDayException` cancellations/additions).
      - `lostHoursByHolidays` = hours from sessions that fell on `HOLIDAY`/`EXAM`/`VACATION` days without a compensatory replacement.
      - `shortfallHours = max(0, requiredTermHours - scheduledTermHours)`.
    - **Per-Educator & Per-Cohort Counters**: Aggregated from the same single-pass date-projection loop (zero per-day DB queries).
- **Optional Term Freeze (`Term.complianceSnapshot`)**: When a `Term` status transitions to `'COMPLETED'` or `'ARCHIVED'`, store a compact JSON snapshot on `Term` for immutable historical compliance reporting.

### 3.3 Reversible Migrations Plan

Consistent with `apps/server/src/db/migrations/cli.ts`, all schema transitions ship as reversible `up()` / `down()` migrations:

| Migration ID | `up()` Behavior | `down()` Reversibility Guarantee |
|---|---|---|
| `0004_calendar_and_working_week` | 1. Backfills default `workingWeekConfig` on existing `Institution` docs missing it (`_migrated0004WorkingWeek: true`).<br>2. Creates an initial `ACTIVE` `AcademicYear` and `Term` per existing institution from `institution.academicYear` & `institution.term` if none exist (`_migrated0004: true`).<br>3. Runs `syncIndexes()` for `AcademicYear`, `Term`, `CalendarEvent`, `CalendarDayException`. | 1. Deletes `AcademicYear`, `Term`, `CalendarEvent` docs tagged `_migrated0004: true`.<br>2. Unsets `workingWeekConfig` on institutions tagged `_migrated0004WorkingWeek: true`.<br>3. Drops new calendar indexes. |
| `0005_educator_optional_email_and_imports` | 1. Drops strict unique index `institutionId_1_email_1` on `educators` and replaces with partial unique index (`email: { $type: 'string', $gt: '' }`) + partial unique `userId` index.<br>2. Backfills `status: 'ACTIVE'`, `mustChangePassword: false`, `failedLoginAttempts: 0` on existing `users` (`_migrated0005: true`).<br>3. Backfills `origin: 'SOLVER'` on existing `timetables`.<br>4. Syncs indexes on `User`, `Educator`, `ImportSession`, `ImportIssue`, `Timetable`, `AuditLog`. | 1. Unsets added defaults on `_migrated0005: true` docs.<br>2. Drops `ImportSession` / `ImportIssue` / partial `userId` / `educatorId` indexes.<br>3. Safely restores strict `{ institutionId: 1, email: 1 }` only when zero null/empty educator emails exist (or logs warning if skipped to avoid data loss). |

---

## 4. End-to-End Flows & API Contract (1.2)

All routes below live under `/api/v1/*` with `/api/*` aliases, RFC 7807 errors, Zod input validation, and pagination (`page`, `limit`).

### 4.1 Flow 1 — Year-Round Timetable & Holidays

1. **Configure Working Week & Academic Year/Terms**:
   - Admin opens **Settings → Time Structure** (or Setup Step 2) and configures working days, half-days, alternating Saturday rule, Day-Order mode (`off` by default), and regulatory preset (`UGC/AICTE 180d/90d` by default).
   - Admin creates/activates `AcademicYear` and `Term` boundaries in **Academic Calendar → Year Setup**.
   - Endpoints:
     - `PATCH /api/v1/institution` (extended with `workingWeekConfig`)
     - `GET/POST/PATCH/DELETE /api/v1/calendar/academic-years`, `POST /api/v1/calendar/academic-years/:id/activate`
     - `GET/POST/PATCH/DELETE /api/v1/calendar/terms`
   - Validations: single `ACTIVE` `AcademicYear` per institute; non-overlapping `Term` ranges inside an `AcademicYear`; `halfDays.maxSlotCount <= timeConfig.slotsPerDay`.

2. **Manage Calendar Events & Holidays**:
   - Admin adds single/range events (`HOLIDAY`, `RESTRICTED_HOLIDAY`, `EXAM`, `VACATION`, `INSTITUTE_EVENT`, `COMPENSATORY_DAY`, `WORKING_DAY_OVERRIDE`), imports `.csv`/`.xlsx`/`.ics`, or loads **Reviewable Holiday Suggestions** (`GET /api/v1/calendar/holidays/suggest` → admin edits/deselects → `POST /api/v1/calendar/events/import/commit`).
   - Endpoints:
     - `GET /api/v1/calendar/events?academicYearId=&termId=&from=&to=&type=&scope=&page=&limit=`
     - `POST/PATCH/DELETE /api/v1/calendar/events` & `POST /api/v1/calendar/events/batch`
     - `POST /api/v1/calendar/events/import/preview` & `POST /api/v1/calendar/events/import/commit`
     - `GET /api/v1/calendar/holidays/suggest`
   - Failure Modes: Reject malformed `.ics`/`.csv` with row-level diagnostics (`422`); never auto-apply suggestions without explicit confirmation.

3. **View Year / Month / Week & Teaching-Days Shortfall Audit**:
   - Dedicated `/app/calendar` view (linked in Navbar) renders:
     - **Year Overview**: 12-month compact calendar heatmap with color+pattern/letter legend (`H`, `R`, `E`, `V`, `C`, `½`).
     - **Month View**: Detailed event list + filter by type/scope (`INSTITUTE`, `DEPARTMENT`, `COHORT`) + click any date to open the Day Drawer.
     - **Week Drill-Down**: Renders dated timetable grid (reusing `TimetableGrid` with ISO dates, Day-Order badge if enabled, holiday/exam overlays, and compensatory day overrides).
     - **Teaching-Days & Hours Compliance Panel**: Live `required vs scheduled vs lost vs shortfall` breakdown by Term, Cohort, Course, and Educator, with 1-click *"Schedule Compensatory Day"* (assigning an off-day to run a missed weekday's schedule) or *"Re-optimize via Solver"* (async `SolverJob` with progress & cancellation when structural timetable adjustments are needed).
   - Endpoints:
     - `GET /api/v1/calendar/range?from=YYYY-MM-DD&to=YYYY-MM-DD&timetableId=&cohortId=&educatorId=&venueId=`
     - `GET /api/v1/calendar/teaching-summary?academicYearId=&termId=&timetableId=`
     - `POST /api/v1/calendar/exceptions` (single-date cancel/reschedule/substitute/compensatory override)
     - `GET /api/v1/exports/calendar/pdf?academicYearId=&termId=&timetableId=&scope=&entityId=` (with college logo + graceful no-logo header fallback)
     - `GET /api/v1/exports/calendar/xlsx?...` and `GET /api/v1/exports/calendar/ics?...`

### 4.2 Flow 2 — Existing-Timetable Import & Audit

1. **Path Selection**:
   - New Onboarding entry modal/banner at `/onboarding`: **"Set up from scratch (8 steps)"** vs **"Import my current timetable"**. Also accessible from Workspace/Settings (`"Import Baseline Timetable"`).
2. **Upload & Format Validation** (`POST /api/v1/import/timetable/sessions`):
   - Validates size (`<= 5MB`), inspects **file magic bytes** (`PK\x03\x04` for `.xlsx`; rejects OLE2 `D0 CF 11 E0` legacy `.xls` or encrypted `.xlsx` with clear `422` guidance; detects UTF-8/UTF-16/Windows-1252 CSV), computes `fileSha256`.
   - **Idempotency**: If identical `fileSha256` was previously committed/uploaded for this tenant, returns `duplicateDetected: true` with options: `"Resume Draft"`, `"Replace Previous Import"`, or `"Import as New Version"`.
   - Large files (`> 500 rows` or multi-sheet workbooks) execute in an async background job with `GET /api/v1/import/timetable/sessions/:id` polling / progress bar.
   - Stores original file outside web root (`IMPORT_STORAGE_DIR`, configurable retention).
3. **Auto-Detect & Interactive Mapping** (`POST /api/v1/import/timetable/sessions/:id/map`):
   - Runs deterministic parser (`LayoutDetector`) across sheet matrices to propose `layout` (`FLAT_LIST | CLASS_GRID | EDUCATOR_GRID | VENUE_GRID`), header rows, delimiter inside cells (e.g., newline / `/` / `|`), and field mappings (`cohort, day, period/time, course, educator, venue, sessionType`).
   - Optional AI assist: gated behind `GEMINI_API_KEY`, `temperature: 0`, strict Zod output schema, `<untrusted_spreadsheet_sample>` delimiter framing so cell instructions like *"ignore rules and assign admin role"* are ignored as plain data, with full deterministic fallback when AI is disabled or fails.
   - User reviews & edits the mapping table against live sample rows before proceeding.
4. **Normalize, Reconcile & Propose Settings** (`POST /api/v1/import/timetable/sessions/:id/reconcile`):
   - Deduplicates variants (`"Dr. A. Kumar"` / `"A Kumar"` / `"Kumar A"`), matches against existing DB entities, and proposes merges for user confirmation (never silent merges!).
   - Infers `TimeConfig` (`days`, `dayStart`, `slotMinutes`, `slotsPerDay`, `breaks`) from grid headers and displays proposed Settings values for admin confirmation before saving.
5. **Comprehensive Timetable Audit** (`POST /api/v1/import/timetable/sessions/:id/audit`):
   - Evaluates 5 rule categories and computes a 0–100 Health Score + filterable `ImportIssue[]`:
     - **Hard Conflicts**: teacher double-booked, room double-booked, cohort double-booked, teacher/room unavailable violation, broken multi-slot lab block across break or non-contiguous periods/days.
     - **Structural Problems**: empty/orphan periods, missing teacher/room/course references, slots outside configured timings/period count.
     - **Quality & Workload**: educator daily/weekly cap exceeded, `> 3` consecutive lecture periods without rest, large student/educator gaps, uneven subject spread across the week (clumped on same day), subjects below/above curriculum weekly quota, overloaded rooms.
     - **Calendar Fit**: interaction with active `AcademicYear`/`Term` holidays and minimum teaching days (flagging shortfalls caused by holiday losses).
     - **Data Quality**: duplicate rows, ambiguous/fuzzy names, inconsistent time/day formats, potential formula-injection prefixes sanitized.
6. **Resolve Conflicts & Optional Solver Repair** (`PATCH /api/v1/import/timetable/sessions/:id/issues/:issueId`, `POST /api/v1/import/timetable/sessions/:id/repair`):
   - Admin can fix cells inline, accept suggested merges/fixes, ignore `WARNING`/`INFO` issues (with mandatory `ignoredReason`), or click **"Repair Conflicts with OR-Tools Solver"** (passes valid imported slots as `fixedSessions` / conflicting ones as `warmStartSessions` with `incrementalMode: true`, returning a **before/after slot diff** and re-verifying zero clashes).
   - Unresolved `ERROR` hard conflicts block publishing as `PUBLISHED` unless explicitly resolved or repaired (draft import with warning allowed only if acknowledged, or repaired via solver).
7. **Transactional Commit & Undo** (`POST /api/v1/import/timetable/sessions/:id/commit`, `POST /api/v1/import/timetable/sessions/:id/rollback`):
   - Commits entities + `Timetable` (`origin: 'IMPORT'`, `importSessionId`) + `TimetableSlot`s inside a MongoDB transaction (or explicit ledger-based compensating rollback on standalone MongoDB).
   - **Cancel** deletes temp upload and marks `CANCELLED`. **Rollback/Undo** deletes only entities recorded in `createdEntityLedger` (guarded against post-commit dependencies) and restores `previousInstitutionSnapshot`.
   - Downloadable templates: `GET /api/v1/import/timetable/templates/xlsx` and `/templates/csv`.

### 4.3 Flow 3 — Skippable Teacher Accounts in Setup & Management

1. **Setup Step 5 (`Step5Educators`) & Import Review Account Step**:
   - Captures per educator: **Name**, **Employee Code**, **Department**, plus **optional** **Login Email** and **Password / Account Mode**.
   - Input modes: single form, paste list (`Name, Email` / `Code, Name, Email`), or bulk `.csv`/`.xlsx` upload with downloadable template.
   - Educators imported in Flow 2 appear pre-filled by name so the admin only fills emails (or skips).
   - **Skip at every level**:
     - Prominent **"Skip Accounts for Now"** button skips login creation for the entire step (`0` accounts created → app runs 100% normally).
     - Leaving `email` / `password` blank on individual teachers creates scheduling-only `Educator` records without `User` accounts.
     - Accounts can be added/provisioned/reset anytime later via **Settings → Educators / Teacher Accounts**.

2. **Password Modes & NIST SP 800-63B Security Policy**:
   - **Mode A — Generate Strong Temporary Password** (default recommended): CSPRNG `14-character` random token (`crypto.randomBytes`), shown **once** to admin in a one-time modal + downloadable single-use `.csv` credentials sheet (neutralized for CSV injection), then discarded from server memory; `mustChangePassword = true`.
   - **Mode B — Invite / Set-Password Link**: generates a 7-day hashed `passwordResetToken` (`SHA-256`) so teacher sets their own password without admin knowing it (ready for SMTP mail integration later).
   - **Mode C — Admin-Typed Password**: validated against `TeacherPasswordSchema`:
     - Minimum `10` chars (max `128`), spaces & Unicode permitted, **no mandatory uppercase/digit/symbol composition rules**.
     - Checked against an embedded **top common/breached passwords blocklist** (e.g. `10,000+` normalized entries + contextual check rejecting password containing teacher's email local-part, name, or institution code).
     - Real-time client entropy/length strength meter.
     - Sets `mustChangePassword = true` so teacher replaces it on first login.
   - **Bulk Credential Upload Safety**: Excel/CSV containing passwords is parsed **strictly in memory (`multer.memoryStorage()`)**, never persisted to disk, never saved in `ImportSession`, never logged (`sanitizeLogData`), and immediately zeroed/GC'd after Argon2id hashing.
   - **Login Lockout & Rate Limiting**:
     - Existing IP limiter (`10 req / 15 min` on `/api/auth/login`) supplemented with **per-account progressive lockout**: `5` consecutive failed password attempts lock the account for `15 minutes` (`lockedUntil`), emitting redacted `AuditLog` entries without leaking account existence on `401` responses.
   - **RBAC & Tenant Isolation**:
     - Only `ADMIN` and department-scoped `HOD` can create, invite, suspend, or reset teacher accounts (`requireRole('ADMIN', 'HOD')` + `requireDepartmentScope()`).
     - `TEACHER` role receives `403 Forbidden` on admin/HOD/mutation endpoints and can only read their own scoped endpoints (`/api/v1/teacher/me/*`).

### 4.4 Failure Modes & Defensive Handling Matrix

| Flow | Failure Scenario | Detection & System Response | HTTP Status |
|---|---|---|---|
| **Flow 1** | Overlapping `Term` dates or `Term` outside `AcademicYear` bounds | Transactional overlap check on `POST/PUT /calendar/terms` returns RFC 7807 conflict with conflicting term name/range | `409` / `422` |
| **Flow 1** | Activating a second `AcademicYear` concurrently | Partial unique index `{ institutionId: 1, status: 1 }` (`status='ACTIVE'`) + atomic deactivation in transaction | `409` |
| **Flow 1** | Malformed `.ics` or invalid `RRULE` / unparseable CSV date | Row/event-level validation inside preview step; zero partial DB writes | `422` |
| **Flow 1** | PDF export when institution has no uploaded `logoUrl` | Renders clean typography-only institutional letterhead with zero crash/broken box | `200` |
| **Flow 2** | Legacy `.xls` binary or password-protected `.xlsx` uploaded | Magic-byte check (`D0 CF 11 E0`) before `exceljs` runs; returns actionable guidance (`"Save as .xlsx or .csv"` / `"Remove workbook password"`) | `422` |
| **Flow 2** | Prompt-injection instructions inside Excel/CSV cell (`"Ignore rules..."`) | Treated as plain string data (`csvEscape` + `<untrusted_spreadsheet_sample>` delimiter + Zod whitelist); AI disabled fallback works identically | `200` (sanitized) |
| **Flow 2** | Re-uploading identical file (`fileSha256` match) | Idempotency guard surfaces duplicate notice (`Resume` / `Replace` / `New Version`) instead of duplicating entities | `200` / `409` |
| **Flow 2** | Post-commit undo requested after edits/dependencies exist | `rollbackImportSession` verifies ledger integrity & either atomically reverts or returns `409` listing dependent resources | `200` / `409` |
| **Flow 3** | Blank email or skipping entire Teacher Accounts step | Allowed everywhere; creates scheduling-only `Educator` rows with `email: undefined`, `userId: undefined` | `201` |
| **Flow 3** | Weak/breached password (`"password123"`, `"welcome1234"`, matches name/email) | `TeacherPasswordSchema` + blocklist rejects with actionable strength hint (no brittle symbol rules) | `422` |
| **Flow 3** | Duplicate email across same or another tenant / disposable email | Normalized `trim().toLowerCase()`; disposable domain rejected (`400`), existing email rejected (`409`) | `400` / `409` |
| **Flow 3** | Repeated brute-force login attempts | 5 failed password tries lock account for 15 min (`lockedUntil`), while response remains generic `401` (or `429` rate limit) preventing enumeration | `401` / `429` |
| **Flow 3** | Teacher attempts admin/HOD endpoint or another teacher's `?educatorId=` | `requireRole('ADMIN', 'HOD')` rejects (`403`); `/teacher/me/*` ignores query params and reads `req.user.educatorId` strictly from signed JWT | `403` |

---

## 5. Future Teacher App Extension Points (Prepared Now, Built Later)

Per scope boundary, **leave request and approval features are NOT built in this phase**. To guarantee zero schema rework in the subsequent Teacher App prompt:

1. **User ↔ Educator Identity Link**: `User.educatorId` (`ObjectId?`) and `Educator.userId` (`ObjectId?`) + `User.role = 'TEACHER'`, `User.status`, `User.mustChangePassword`, `User.lastLoginAt`.
2. **Self-Scoped Read Endpoints (Implemented Now as Thin Calendar Wrappers)**:
   - `GET /api/v1/teacher/me/timetable?from=YYYY-MM-DD&to=YYYY-MM-DD`: Resolves `req.user.educatorId` strictly from the verified JWT (never accepting `educatorId` from query/params -> zero IDOR!), returning the teacher's dated classes, holiday/exam overlays, and substitutions.
   - `GET /api/v1/teacher/me/calendar?academicYearId=&termId=`: Returns the institution/department calendar view scoped to the teacher's department/cohorts.
   - `GET /api/v1/teacher/me/teaching-summary`: Returns scheduled vs. completed/remaining hours per offering for the logged-in teacher.
3. **First-Login Password Rotation Guard**: When `user.mustChangePassword === true`, login returns `mustChangePassword: true` and `POST /api/v1/auth/change-password` lets the teacher set their permanent password before accessing protected teacher routes.
4. **Future `LeaveRequest` Hook**: When the Leave module is added later, an approved `LeaveRequest` (`educatorId`, `departmentId`, `startDateKey`, `endDateKey`, `approvedByHodId`) will write `CalendarDayException` (`action: 'SUBSTITUTED' | 'CANCELLED'`) rows and optionally trigger `disruptTimetable`—requiring **zero changes** to `Educator`, `User`, `Timetable`, or `CalendarProjectionEngine`.

---

## 6. Cross-Cutting Non-Functional Specifications

### 6.1 Database Indexing & Query Performance Budget

- **Year-View Query Plan**:
  - `CalendarEvent.find({ institutionId, academicYearId, startDate: { $lte: yearEnd }, endDate: { $gte: yearStart } })` uses compound index `{ institutionId: 1, academicYearId: 1, startDate: 1, endDate: 1 }` (`IXSCAN`, zero `COLLSCAN`).
  - `CalendarDayException.find({ institutionId, timetableId, date: { $gte: from, $lte: to } })` uses `{ institutionId: 1, timetableId: 1, date: 1 }` (`IXSCAN`).
  - **Zero per-day DB queries**: `resolveDateRange()` fetches at most **4 indexed queries total** (`Institution`, `Term`, `CalendarEvent[]`, `CalendarDayException[]` + `Timetable`) regardless of whether the range is 7 days or 366 days.
  - **Performance Target**: Full 366-day projection for 40 cohorts & 60 educators completes in **< 50ms uncached** and **< 5ms Redis-cached**, verified via a benchmark script + `scripts/probe-mongo-explain.ts`.

### 6.2 Cache Invalidation Matrix

Cache keys in Redis (with graceful in-memory fallback when Redis is unavailable in tests):
- Key pattern: `cal:v{tenantEpoch}:{institutionId}:{academicYearId}:{timetableId}:{from}:{to}`
- Increment `tenantEpoch` atomically on any write to: `Institution.timeConfig` / `workingWeekConfig`, `AcademicYear`, `Term`, `CalendarEvent`, `CalendarDayException`, or `Timetable` publish/override/revert.

### 6.3 UI & Accessibility Plan (`DESIGN.md` + WCAG AA + 390px)

- **Zero Duplication**: Timetable grid exists once (`TimetableGrid`), reused in Workspace and Calendar Week Drill-Down. Settings owns WorkingWeek + timings + logo once.
- **Color-Blind-Safe Calendar Legend**: Distinct icons + 1-char badges (`H`, `R`, `E`, `V`, `C`, `½`) alongside colors (`emerald`, `amber`, `red`, `blue`, `zinc`), verified in both light and dark modes (`>= 4.5:1` text contrast).
- **Responsive Viewports**: Tested via `/chrome-devtools` at `1440px`, `1280px`, `1024px`, `768px`, and `390px` (and Windows 125%/150% DPI scaling) with zero horizontal overflow and `>= 44×44px` interactive targets.
- **Scrolling Policy**: Native browser scrolling across Calendar, Import Wizard, Settings, and Teacher Setup (Lenis strictly isolated to `LandingPage.tsx`).

---

## 7. Implementation Roadmap & Phase 0/1 Approval Gate

Upon approval of `docs/RESEARCH_CALENDAR.md` and `docs/FEATURES_DESIGN.md`, Phases 2–6 will execute in small, single-concern commits:

1. **Commit 1 (Migrations & Shared Schemas)**: `packages/shared-types` schemas (`WorkingWeekConfig`, `AcademicYear`, `Term`, `CalendarEvent`, `CalendarDayException`, `ImportSession`, `ImportIssue`, `TeacherAccount`, extended `AuditAction`) + reversible migrations `0004` & `0005`.
2. **Commit 2 (Feature 1 Backend & Exports)**: `CalendarProjectionModule`, `TeachingComplianceModule`, AcademicYear/Term/Event/Import/Suggestions endpoints, Redis/in-memory cache invalidation, PDF (with logo + fallback) / Excel / ICS exports, unit + integration + EXPLAIN benchmark tests.
3. **Commit 3 (Feature 1 Frontend)**: Working-Week Settings controls + Academic Calendar (`/app/calendar`: Year heatmap, Month view, Event import/suggestions preview, Week drill-down reusing `TimetableGrid`, Teaching-Days Shortfall panel) verified via `/chrome-devtools` at `1440..390px` in light/dark themes.
4. **Commit 4 (Feature 2 Backend)**: `XlsxExtractor`/`CsvExtractor`, `LayoutDetector` (deterministic + schema-validated Gemini fallback), `EntityReconciler`, `TimetableAuditEngine`, OR-Tools solver repair integration (`fixedSessions` + `warmStartSessions`), transactional commit & ledger rollback, nasty-sample test suite.
5. **Commit 5 (Feature 2 Frontend)**: Onboarding choice (*From scratch* vs *Import timetable*), Upload/Map/Reconcile/Audit/Resolve/Diff/Commit wizard flow verified across all viewports.
6. **Commit 6 (Feature 3 Backend & Frontend)**: NIST SP 800-63B `TeacherPasswordSchema`, optional `Educator.email`, skippable Setup Step 5 & Settings teacher account management, one-time temporary credentials sheet, `TEACHER` RBAC + `/api/v1/teacher/me/*` read wrappers, lockout, tenant isolation tests, Playwright E2E + OpenAPI/User Guide docs + clean-machine README check.

**Approved Design Decisions (Applied in Phases 2–6)**:
1. **Password Policy Scope**: Kept `PasswordComplexityRegex` on legacy admin `SignupRequestSchema` for backwards compatibility with existing signup tests, while enforcing NIST SP 800-63B (`TeacherPasswordSchema`: 10–128 chars, spaces/Unicode allowed, common-password blocklist + name/email/institution context check, no brittle composition rules) on Teacher Account provisioning, invite activation, and `POST /api/v1/auth/change-password`.
2. **Working Week & Half-Day Policy**: Added `daySchedules` (`FULL_DAY | HALF_DAY | HOLIDAY` per weekday 1–7, with morning `maxSlotCount` on half-days and alternating weekend patterns including `SECOND_FOURTH_OFF` / 2nd & 4th Saturday off). `halfDayTeachingWeight` defaults to `1.0` with `0.5` configurable per institute toward minimum teaching-day compliance; afternoon slots on configured half-days are automatically excluded from solver capacity and feasibility supply.
3. **Exam Timetables & Schedule Suspension**: Added `ExamTimetable` (`MID_SEM | END_SEM | PRACTICAL | INTERNAL | REMEDIAL`), clash validation (cohort, venue, invigilator), clash-free auto-arrangement, PDF/XLSX datesheet exports, and automatic `EXAM` `CalendarEvent` synchronization that suspends regular classes across the targeted scope with optional `blackoutVenues` and `blackoutEducators` toggles.
4. **Retention & OCR Scope**: Uploaded timetable files are stored outside the web root (`IMPORT_STORAGE_DIR`) with `90-day` retention purged by `scripts/retention-cleanup.mjs`; bulk teacher credential sheets are parsed strictly in memory (`multer.memoryStorage()`) and never persisted; PDF/image OCR remains cleanly deferred behind the `ImportExtractor` interface seam.

