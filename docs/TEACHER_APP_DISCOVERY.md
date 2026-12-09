# ChronosAI — Teacher Mobile App & Leave Management Discovery Report

**Document**: `docs/TEACHER_APP_DISCOVERY.md`  
**Phase**: Phase 0 — Codebase Discovery, External Research & Mobile Architecture Feasibility  
**Status**: Approved with Confirmed Decisions (Ready for Phase 2+ Implementation)  
**Target Host Constraint**: Windows development workstation (no local macOS / Xcode)

---

## Table of Contents
1. [Executive Summary](#1-executive-summary)
2. [0.1 Codebase Discovery](#2-01-codebase-discovery)
   - [Monorepo Stack & Workspace Layout](#21-monorepo-stack--workspace-layout)
   - [Authentication, Session & Password Policies](#22-authentication-session--password-policies)
   - [Roles, Tenancy & Permission Enforcement](#23-roles-tenancy--permission-enforcement)
   - [Calendar Service, Timetable Projection & Time Source of Truth](#24-calendar-service-timetable-projection--time-source-of-truth)
   - [Teacher & User Data Models (Skippable Account Invariant)](#25-teacher--user-data-models-skippable-account-invariant)
   - [Notification, Mail, File Storage & Background Job Readiness](#26-notification-mail-file-storage--background-job-readiness)
   - [Existing Teacher Endpoints & Gap Analysis](#27-existing-teacher-endpoints--gap-analysis)
   - [Reusable Frontend Shell, Design Tokens & Shareable Code](#28-reusable-frontend-shell-design-tokens--shareable-code)
3. [0.2 Research & Policy Verification (Cited)](#3-02-research--policy-verification-cited)
   - [Teacher Mobile UX ("First 5 Seconds" & On-Campus Ergonomics)](#31-teacher-mobile-ux-first-5-seconds--on-campus-ergonomics)
   - [Higher-Education Leave Domain & Policy Matrix](#32-higher-education-leave-domain--policy-matrix)
   - [Substitution / Arrangement Workflows & Fairness Constraints](#33-substitution--arrangement-workflows--fairness-constraints)
   - [Offline Sync & Tokenized ICS Calendar Subscriptions](#34-offline-sync--tokenized-ics-calendar-subscriptions)
   - [Push Notifications (FCM HTTP v1 & APNs)](#35-push-notifications-fcm-http-v1--apns)
   - [Global Mobile OS Market Share & Minimum OS Baseline](#36-global-mobile-os-market-share--minimum-os-baseline)
4. [0.3 Mobile Technology, Build/CI, Store & Distribution Strategy](#4-03-mobile-technology-buildci-store--distribution-strategy)
   - [Framework Comparison & Recommendation](#41-framework-comparison--recommendation)
   - [Windows-to-iOS Cloud CI/CD Comparison](#42-windows-to-ios-cloud-cicd-comparison)
   - [Developer Accounts, Fees, D-U-N-S & Fee Waivers](#43-developer-accounts-fees-d-u-n-s--fee-waivers)
   - [App Distribution Strategies](#44-app-distribution-strategies)
   - [Store Compliance Checklist (Apple App Store & Google Play)](#45-store-compliance-checklist-apple-app-store--google-play)
   - [Key Risks & Mitigations](#46-key-risks--mitigations)
   - [Open Questions for User Approval](#47-open-questions-for-user-approval)

---

## 1. Executive Summary

ChronosAI already possesses a strong architectural foundation for the Teacher App and Leave Management workflows:
- **Multi-tenant core** (`TenantContext` via `AsyncLocalStorage` + `tenantScopingPlugin`), **RBAC** (`ADMIN`, `HOD`, `COORDINATOR`, `TEACHER`, `VIEWER`), and **Argon2id + 15-min JWT + rotating SHA-256 refresh tokens**.
- **Separated `Educator` and `User` records** joined by optional partial unique indexes (`userId` / `educatorId`), allowing institutes to operate seamlessly even when zero teachers have login accounts.
- **Deterministic UTC calendar projection** (`resolveDateRange`) backed by Redis versioned invalidation (`cal:ver:{institutionId}`), working-week rules (5-day / 5.5-day / 6-day / 2nd-Saturday off), exam timetables with `invigilatorIds`, and a `CalendarDayException` schema that already defines `CANCELLED | RESCHEDULED | SUBSTITUTED | COMPENSATORY_ADD`.
- **Teacher self-service read endpoints** (`GET /api/v1/teacher/me/timetable`, `/me/calendar`, `/me/teaching-summary`) and a web preview (`TeacherDashboardPage.tsx`) already enforce strict `req.user.educatorId` JWT pinning (preventing IDOR).

To support production Android/iOS teacher apps and HOD-approved leave with substitution coverage **without breaking existing setups**, seven core capability gaps must be bridged:
1. **Mobile-compatible Bearer + refresh token transport & per-device revocation** (`/auth/login`, `/auth/refresh`, `/auth/change-password` currently emit tokens only via `httpOnly; SameSite=Strict` cookies).
2. **HOD dual-role self-service**: HODs with an `educatorId` cannot currently view their own teaching timetable under `/api/v1/teacher/me/*` (currently restricted strictly to `TEACHER`), and HODs need an upward leave approver (`ADMIN`) so they never approve their own leave.
3. **Institution-configurable Leave Policies, Balances, Requests & Holidays/Sandwich Evaluation Engine**.
4. **Substitution & Duty Coverage Engine** (`SubstitutionAssignment` ledger + substitute ranking + conflict-free assignment that overlays on top of the published weekly timetable without modifying OR-Tools base slots).
5. **Notification Center + Push Delivery (`FCM HTTP v1` + APNs via FCM) + Optional SMTP Adapter**.
6. **Persistent Supporting-Document Storage** (local encrypted/scoped disk or S3-compatible bucket for medical/OD attachments; currently only in-memory `multer` exists).
7. **Cross-platform Mobile App (`apps/mobile`)** recommended on **React Native + Expo SDK 54/55 (New Architecture)** sharing Zod schemas, DTO types, and UTC date utilities from `@chronosai/shared-types` and built for iOS via **Expo EAS Build / macOS cloud runners** from our Windows workstation.

---

## 2. 0.1 Codebase Discovery

### 2.1 Monorepo Stack & Workspace Layout

Verified from root `package.json`, workspace manifests, and running Docker containers:

| Layer | Technology & Version | Notes / Verified Location |
| :--- | :--- | :--- |
| **Monorepo** | npm workspaces (`packages/*`, `apps/*`), Node `24.20.0`, npm `11.19.0`, TypeScript `5.7.3` | `package.json` |
| **Shared Contracts** | `@chronosai/shared-types` (`zod ^4.6.7`, pure ESM + `.d.ts`) | `packages/shared-types/src/` |
| **Web Client** | React `19.0.0`, Vite `6.2.0`, Tailwind CSS `v4.0.9`, `@base-ui/react ^1.9.0`, `react-router-dom ^7.18.6`, `lucide-react` | `apps/client/package.json` |
| **API Server** | Express `^4.21.2`, Mongoose `^9.12.2`, `argon2 ^0.45.2`, `jsonwebtoken`, `ioredis ^6.1.0`, `helmet`, `cors`, `multer`, `pdfkit`, `exceljs`, `sharp`, `zod ^4.6.7` | `apps/server/package.json`, `apps/server/src/app.ts` |
| **Constraint Solver** | Python `3.14.5` + Google OR-Tools CP-SAT HTTP microservice | `apps/solver/`, container `chronosai-solver` |
| **Data Stores** | MongoDB `7.0` (`chronosai-mongo`), Redis `7.4-alpine` (`chronosai-redis`) | Verified healthy via `docker ps` |
| **Quality Gate** | Vitest `^3.2.7`, ESLint `^9.20.1`, Playwright `^1.65.1`, Python `unittest` | `npm run ci` (`437` tests passing at baseline `c9fcf37`) |

### 2.2 Authentication, Session & Password Policies

Verified across `apps/server/src/middleware/auth.ts`, `apps/server/src/controllers/authController.ts`, `apps/server/src/models/RefreshToken.ts`, and `apps/server/src/utils/crypto.ts`:

- **Token Extraction (`authenticate`)**: Checks `req.cookies?.accessToken || req.cookies?.jwt` first, and **already falls back to `Authorization: Bearer <token>`** (`auth.ts`). Downstream handlers run inside `TenantContext.run(payload.institutionId, next)`.
- **Access & Refresh Lifetimes**:
  - Access JWT: `15m` expiry signed with `JWT_ACCESS_SECRET`, embedding `{ userId, institutionId, role, departmentId, educatorId, mustChangePassword, emailVerified }`.
  - Refresh Token: 32-byte CSPRNG opaque token, hashed with **SHA-256** (`hashToken`), stored in `RefreshToken` collection with **7-day TTL index** (`expiresAt`), atomic single-use rotation (`revokedAt`, `replacedByTokenHash`), and **reuse detection tripwire** (replaying a revoked token revokes *all* active tokens for that user).
- **Password Hashing & Lockout**:
  - **Argon2id** (`memoryCost: 65536` KiB, `timeCost: 3`, `parallelism: 4`).
  - Brute-force protection: **5 failed attempts** trigger a **15-minute `lockedUntil` lockout**.
  - `mustChangePassword` boolean + context-aware `TeacherPasswordSchema` (`validateTeacherPasswordContext` blocks passwords containing the teacher's name, email local-part, or institution code).
- **Rate Limiting**: Dedicated `loginLimiter`, `signupLimiter`, `inviteLimiter`, and `importLimiter` backed by Redis/memory (`apps/server/src/middleware/rateLimiters.ts`).
- **CSRF / Cookie Posture vs Mobile Gap**:
  - `setAuthCookies()` writes `httpOnly: true`, `sameSite: 'strict'`, `secure: isProduction`.
  - **GAP 1 (Auth Transport)**: `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, and `POST /api/v1/auth/change-password` currently **do not return `accessToken` or `refreshToken` in the JSON body** (cookies only), and `/auth/refresh` + `/auth/logout` only read refresh tokens from `req.cookies`. Native iOS/Android apps (`SecureStore` / `Keychain` / `Keystore`) require explicit Bearer/JSON token delivery (gated by `X-Client-Platform: mobile` or opt-in body flag so the web SPA retains strict `httpOnly` cookie isolation against XSS).
  - **GAP 2 (Device Tracking)**: `RefreshToken` tracks `{ userId, institutionId, tokenHash, expiresAt, revokedAt, replacedByTokenHash, ipAddress, userAgent }`, but lacks `{ deviceId, deviceName, platform, appVersion, pushToken, pushProvider, lastUsedAt }` needed for push routing and per-device "Sign out this device" controls.
  - **GAP 3 (Account Deletion / Privacy Compliance)**: No user/teacher session management screen or self-initiated account deletion/deactivation flow exists (needed for Apple Guideline 5.1.1(v) and Google Play Data Safety clarity — analyzed in Section 0.3).

### 2.3 Roles, Tenancy & Permission Enforcement

Verified across `packages/shared-types/src/user.ts`, `apps/server/src/plugins/tenantScopingPlugin.ts`, `apps/server/src/middleware/auth.ts`, `apps/server/src/routes/teacherRoutes.ts`, `apps/server/src/routes/calendarRoutes.ts`, and `apps/client/src/routes/AppRoutes.tsx`:

- **Roles**: `ADMIN | HOD | COORDINATOR | TEACHER | VIEWER`.
- **Tenant Isolation**: Every domain Mongoose schema registers `tenantScopingPlugin`, injecting `{ institutionId }` automatically from `AsyncLocalStorage` (`TenantContext`). Unscoped cross-tenant queries require explicit `.setOptions({ skipTenantScoping: true })` (used only for email uniqueness checks on login/signup/reset).
- **Department Scoping (`requireDepartmentScope()`)**: When `req.user.role === 'HOD'`, middleware verifies `req.user.departmentId` exists and rejects mutations targeting another `departmentId` (`403 Forbidden`).
- **Route Surface**:
  - `/api/v1/teachers/*`: `ADMIN | COORDINATOR | HOD` (+ `requireDepartmentScope()`).
  - `/api/v1/teacher/me/*`: Currently `requireRole('TEACHER')` ONLY.
  - **GAP 4 (HOD-as-Teacher Dual Role)**: In real colleges, HODs are also faculty members with an `Educator` record (`user.educatorId` populated, `user.role === 'HOD'`). Currently, calling `/api/v1/teacher/me/*` as an `HOD` returns `403 Forbidden`. Moreover, when an HOD applies for leave, they must **never** be allowed to self-approve; their request must route upward to `ADMIN` (Dean/Principal/Registrar).

### 2.4 Calendar Service, Timetable Projection & Time Source of Truth

Verified across `apps/server/src/models/Institution.ts`, `apps/server/src/services/calendarProjectionService.ts`, `apps/server/src/services/calendarCacheService.ts`, `apps/server/src/models/CalendarDayException.ts`, and `apps/server/src/models/ExamTimetable.ts`:

- **Single Source of Truth (`Institution`)**: `Institution` holds `timeConfig` (`days: number[]`, `dayStart`, `slotMinutes`, `slotsPerDay`, `breaks[]`), `workingWeekConfig` (full/half-day/Saturday rules e.g. 2nd & 4th Saturday off), `timezone` (default `'Asia/Kolkata'`), `logoUrl`, `academicYear`, and `term`.
- **Projection Engine (`resolveDateRange`)**: Accepts `{ institutionId, academicYearId?, termId?, fromDateKey, toDateKey, timetableId?, cohortId?, educatorId?, includeSessions }` and returns:
  - Day classification (`REGULAR_TEACHING`, `HALF_DAY`, `WEEKLY_OFF`, `HOLIDAY`, `EXAM_DAY`, `VACATION`, `COMPENSATORY_TEACHING`).
  - Effective slots mapped cleanly to `ProjectedSessionItem`s (handling `CalendarDayException` actions `'CANCELLED' | 'RESCHEDULED' | 'SUBSTITUTED' | 'COMPENSATORY_ADD'` and `ExamTimetable` session blackouts).
- **Versioning & Caching (`calendarCacheService.ts`)**: Uses atomic Redis counter `cal:ver:{institutionId}` (`INCR` on calendar mutations, exam publishes, or exceptions) with bounded in-memory fallback (`MAX_MEMORY_ENTRIES = 500`). Any leave approval or substitution assignment **must** bump this version counter so teacher & admin views reflect live changes immediately.
- **Exam & Invigilation (`ExamTimetable`)**: Stores exam entries with `dateKey`, `startTime`, `endTime`, `cohortIds`, `venueIds`, and `invigilatorIds: ObjectId[]`. Already included in `getMyTeachingSummary`.
- **GAP 5 (Leave & Substitution Projection Overlay)**: `CalendarDayException` already defines `SUBSTITUTED`, and `TimetableSlot` stores the immutable solved baseline, **but** no `LeaveRequest` or `SubstitutionAssignment` collection/lifecycle exists yet, nor does `resolveDateRange` overlay approved leave vs substitute assignments cleanly for both the **absent teacher** (`ON_LEAVE` / `COVERED_BY_SUBSTITUTE`) and the **covering teacher** (`SUBSTITUTING` / `EXTRA_DUTY`).

### 2.5 Teacher & User Data Models (Skippable Account Invariant)

Verified in `apps/server/src/models/Educator.ts` and `apps/server/src/models/User.ts`:

- `Educator` requires `{ institutionId, employeeCode, name, departmentId, maxHoursPerDay, maxHoursPerWeek }` and has **optional** `email` and `userId`.
- Partial unique indexes ensure duplicate accounts never collide while leaving unlinked teachers valid:
  - `Educator`: `{ institutionId: 1, userId: 1 }` (`unique`, `partialFilterExpression: { userId: { $exists: true } }`)
  - `Educator`: `{ institutionId: 1, email: 1 }` (`unique`, `partialFilterExpression: { email: { $exists: true } }`)
  - `User`: `{ institutionId: 1, educatorId: 1 }` (`unique`, `partialFilterExpression: { educatorId: { $exists: true } }`)
- **Critical Invariant Confirmed**: Setup Steps 1–8, CSV imports, solving, exports, and even substitution assignments **must continue working** when an `Educator` has no `User` record (`userId === undefined`). When an unlinked substitute teacher is assigned a class, the system must record the substitution against `educatorId` cleanly without failing push delivery or requiring a mobile login.
- **GAP 6 (Teacher Profile Metadata for Leave/Substitutes)**: `Educator` currently has `qualifiedCourseIds`, `maxHoursPerDay`, `maxHoursPerWeek`, `unavailableSlots`, and `preferredSlots`, but lacks optional employment/leave attributes (`designation`, `employmentType: PERMANENT | CONTRACT | VISITING | ADJUNCT`, `joiningDate`, `phone`, `icsFeedTokenHash`, `icsFeedEnabled`).

### 2.6 Notification, Mail, File Storage & Background Job Readiness

Verified across `apps/server/src/` via recursive search (`Select-String`):

| Subsystem | Current Codebase State | Gap for Mobile & Leave System |
| :--- | :--- | :--- |
| **Email / SMTP** | Zero SMTP/`nodemailer` dependencies exist. `verifyEmail.ts` performs syntax, disposable domain, and DNS MX validation only. Password resets & invites return `debugResetToken`/`debugInviteToken` only in non-production. | Need a pluggable notification dispatcher supporting **In-App + Push (FCM/APNs)** immediately, with **optional SMTP (`nodemailer`)** activated via env config (`SMTP_HOST` etc.) so password reset / invite / leave emails degrade gracefully when SMTP is unconfigured. |
| **Push Notifications** | None present (`firebase-admin` / APNs not installed). | Need `DeviceRegistration` (or `RefreshToken` device fields + push token table), `FCM HTTP v1` sender via `firebase-admin` (or direct OAuth2 REST client to avoid heavy SDK bloat), and graceful no-op fallback in local/test envs when credentials are omitted. |
| **File Storage** | `multer` with `multer.memoryStorage()` (`5 MB` limit) used for transient import parsing (`importRoutes.ts`, `calendarRoutes.ts`). `IMPORT_STORAGE_DIR` and `IMPORT_RETENTION_DAYS` exist in `env.ts`. | Leave supporting documents (medical certificates, conference/duty orders) require persistent storage (`LEAVE_STORAGE_DIR` local disk adapter behind a `StorageProvider` interface + optional S3/MinIO adapter) with MIME magic-byte verification, sanitized UUID filenames, and tenant/ownership-gated authenticated download endpoints (never static public URLs). |
| **Background Jobs** | `SolverJob` uses MongoDB persistence + `setImmediate`/interval pump + SSE (`solverJobService.ts`) plus `ioredis`. Zero cron/scheduled worker framework (`bullmq`/`node-cron`) is installed. | Need lightweight Redis/Mongo-backed job workers for: (1) async push notification dispatch & retry, (2) reminder digests (e.g., pending HOD approvals > 24h, upcoming substitute class reminder), and (3) academic-year leave balance rollover/accrual runs. |
| **Audit Logging** | `AuditLog` model + `recordAuditLog()` helper in `utils/auditLogger.ts` already captures IP, user-agent, resourceId, and diffs across 17 `AuditAction` enum values. | Extend `AuditAction` enum for leave policies, leave applications, approvals/rejections/cancellations, substitution proposals/assignments, device revocations, and ICS token rotations. |

### 2.7 Existing Teacher Endpoints & Gap Analysis

Verified in `apps/server/src/controllers/teacherController.ts` lines 249–497:

1. `GET /api/v1/teacher/me/timetable?from=YYYY-MM-DD&to=YYYY-MM-DD`
   - Resolves `selfEducatorId = req.user.educatorId` cleanly (returns `404` if unlinked).
   - Queries `Institution` (`name, timezone, timeConfig, workingWeekConfig`), **published `Timetable`** (`{ institutionId, status: 'published' }`), `Educator` (`employeeCode, name, email, departmentId, maxHoursPerDay, maxHoursPerWeek`), and `resolveDateRange({ includeSessions: true })`.
   - Returns `{ data: { educator, institutionName, timeConfig, workingWeekConfig, publishedTimetable, weeklySessions, projection } }`.
   - **Gaps**:
     - `logoUrl` is **omitted** from the `Institution` projection (`Settings is single source of truth for periods, timings, breaks and the college logo` — mobile header/cards need `logoUrl` + `institutionCode`).
     - No `today` / `nextSession` precomputed digest.
     - `weeklySessions` and `projection.days[].sessions[]` have no leave/substitution overlay flags (e.g., `coverageStatus`, `substituteEducatorName`, `coveringForEducatorName`, `leaveRequestId`).
     - No `ETag` / `If-None-Match` or `version` token tied to Redis `cal:ver` for bandwidth-efficient mobile offline delta sync.
2. `GET /api/v1/teacher/me/calendar?from=...&to=...&academicYearId=...&termId=...`
   - Calls `resolveDateRange(..., { educatorId: selfEducatorId, includeSessions: false })`.
   - Returns `{ data: projection }` (full year/term day statuses, holidays, exams, vacations).
   - **Gap**: Does not annotate dates where the logged-in teacher has `APPROVED` or `PENDING` leave, or approved `SUBSTITUTING` / `EXAM_INVIGILATION` counts per date for crisp mobile year-calendar dot indicators.
3. `GET /api/v1/teacher/me/teaching-summary?from=...&to=...&academicYearId=...&termId=...`
   - Calls `evaluateTeachingCompliance` + queries published `ExamTimetable` entries matching `invigilatorIds: selfEducatorId`.
   - Returns `{ data: { educator, range, academicYear, term, dayCounts, workload, invigilationDuties } }`.
   - **Gaps**: `workload` reflects *static baseline* scheduled hours (`weeklySessions`) without subtracting approved leave sessions or adding completed/upcoming substitution hours and leave balance summary.

### 2.8 Reusable Frontend Shell, Design Tokens & Shareable Code

Verified in `DESIGN.md`, `apps/client/src/index.css`, `apps/client/src/components/`, and `packages/shared-types/package.json`:

- **Design Tokens (`DESIGN.md` & `index.css`)**:
  - Aesthetic: **Precision Industrial Brutalism & Swiss Technical Typography** — Light canvas `#FAFAFA` / Surface `#FFFFFF` / Ink `#18181B` (`Zinc 900`, 16.5:1); Dark canvas `#121215` / Surface `#16161A` / Elevated `#1E1E24` / Paper `#FAFAFA` (14.8:1); Cobalt action accent `#2563EB` / `#3B82F6`; Emerald live/clear `#10B981`; Amber practical/warning `#D97706`/`#FBBF24`; Red clash `#DC2626`/`#F87171`.
  - Fonts: `Plus Jakarta Sans` (display/UI) + `JetBrains Mono` (slot times `09:00–10:00`, room anchors, course codes, day counts).
  - Radius discipline: Containers `12px`, cards `8px`, buttons/pills `6px`, status chips `4px`; minimum `44×44px` touch targets on coarse pointers.
- **Reusable Web Shell Components**:
  - `Navbar.tsx`: Institution logo (`institution.logoUrl`), title, role-aware links (`/app`, `/app/calendar`, `/app/import`, `/app/settings`, `/app/teacher`), theme toggle (`light/dark/system`), user dropdown.
  - `ui/`: `button.tsx`, `Input.tsx`, `Badge.tsx`, `SegmentedControl.tsx`, `ResponsiveDialog.tsx` (desktop dialog / mobile bottom-sheet), `Accordion.tsx`, `spinner.tsx`.
  - `PasswordStrengthMeter.tsx` & `TeacherDashboardPage.tsx`: Already implement `evaluatePasswordStrength`, forced `mustChangePassword` rotation, and RFC 7807 `ApiError` parsing (`lib/api.ts`).
- **Shareable Code Strategy (`@chronosai/shared-types` & `@chronosai/mobile-core`)**:
  - **100% Shareable As-Is**: `packages/shared-types/src/` uses only `zod ^4.6.7` + pure TypeScript (zero Node/DOM/Express/Mongoose imports). Auth schemas, `TimeConfig`, `WorkingWeekConfig`, `Calendar`, `PasswordPolicy` (`TeacherPasswordSchema`, `validateTeacherPasswordContext`), plus all new `LeavePolicy`, `LeaveRequest`, `Substitution`, and `Notification` Zod schemas can be imported directly by both Vite web and React Native / Expo mobile.
  - **Move to Shared Package**: `apps/server/src/utils/dateKeys.ts` (84 lines of pure UTC `YYYY-MM-DD` date math with zero Node APIs) and slot-time range calculators (`computeSlotTimeRange` from `calendarExportService.ts`) should be extracted to `@chronosai/shared-types` (or `@chronosai/core`) so web, server, and mobile compute identical period start/end times and day boundaries offline!

---

## 3. 0.2 Research & Policy Verification (Cited)

### 3.1 Teacher Mobile UX ("First 5 Seconds" & On-Campus Ergonomics)

Research across faculty scheduling tools (Ellucian Banner/Experience, Workday Student/Faculty, ManageBac, Classe365, Google Calendar mobile) and classroom walk-between patterns identifies what a teacher needs **within 5 seconds of opening the app** while walking between buildings:
1. **Immediate Now / Next Anchor Card (Above the Fold)**:
   - Either *"In Progress Now — 12m remaining"* OR *"Next Up in 18m"*, displaying **Room/Block (`LH-204`)** and **Course Code + Section (`CS301 · CSE-3A`)** in high-contrast monospace so a faculty member checks their destination at a glance in bright outdoor daylight or dim corridors.
   - If the institution is closed today (`HOLIDAY`, `WEEKLY_OFF`, `VACATION`) or the teacher is on `APPROVED` leave, show an unmistakable banner immediately (*"Holiday — Diwali · Next teaching day: Thu 14 Nov"* or *"On Approved Casual Leave today · 3 classes covered"*).
2. **Actionable Disruption Badges**:
   - Explicitly distinguish regular classes from **Substitute Duty Added** (*"Covering Dr. Verma · PHY102 · LH-105"*, high-visibility amber/cobalt border), **Exam Invigilation**, and **Covered / Cancelled**.
3. **One-Thumb Bottom Navigation (<= 4–5 tabs)**:
   - `Today` (Now/Next + Daily Timeline + Quick Apply Leave), `Timetable` (Day/Week swipeable grid + offline cache indicator), `Calendar` (Year/Month status dots + Compliance/Teaching days + ICS sync), `Leave` (Balances + Request Wizard + History), `Alerts/Profile` (Push notifications + Device/Security settings + Account deletion/export).
4. **Offline-First Read Reliability**:
   - Campus basements, concrete lecture halls, and rural campuses frequently suffer cellular dead zones. Teachers expect **instant cached render (< 150ms)** of their timetable and year calendar from local SQLite, with a subtle *"Last synced 14m ago"* chip rather than a blocking spinner.

### 3.2 Higher-Education Leave Domain & Policy Matrix

ChronosAI serves multi-tenant institutions whose rules vary across central universities, state technical universities, autonomous engineering colleges, and private institutes. Verified from official **University Grants Commission (UGC) Regulations** (*UGC Regulations on Minimum Qualifications for Appointment of Teachers and Other Academic Staff in Universities and Colleges* — clauses cited via `ugc.gov.in` & `du.ac.in`), faculty leave frameworks categorize leave into:

| Leave Category | Standard Regulatory Reference (UGC / College Norms) | Configurable Parameters Required in ChronosAI |
| :--- | :--- | :--- |
| **Casual Leave (CL)** | **8 days per academic year** (`ugc.gov.in`). Cannot combine with EL/Medical except SCL; **can** combine with Sundays, weekly offs, and public/restricted holidays; enclosed Sundays/holidays are *not* counted against the 8-day CL quota under UGC statutory rules (though private/state colleges often enable a **Sandwich Rule** — see below). | `annualQuotaDays` (default `8`), `allowHalfDay` (`true`), `allowPeriodWise` (optional), `maxConsecutiveDays` (e.g. `3`), `sandwichMode`, `carryForwardLimit: 0` |
| **Restricted Holiday (RH)** | Typically **2 optional days/yr** chosen from an institute-declared RH list (`CalendarEvent` already supports `HOLIDAY` / `RESTRICTED_HOLIDAY` classification). | `annualQuotaDays` (`2`), `requiresMatchingCalendarEventType: 'RESTRICTED_HOLIDAY'`, `noticeDaysMin` (`1`) |
| **Duty Leave / On-Official-Duty (OD)** | Up to **30 days per academic year** (`du.ac.in`) for conferences, seminars, invited lectures, university exam/inspection duty, or UGC/AICTE committees. Treated as duty (no salary deduction); combinable with EL/HPL. | `annualQuotaDays` (`30`), `requiresDocument: true` (e.g., invitation/order), `autoApproveForHod` (`false`), `countsTowardComplianceAsPresent: true` |
| **Special Casual Leave (SCL)** | Up to **10 days/yr** (`ugc.gov.in`) for conducting university/public exams, inspections, or statutory welfare purposes; non-accumulating. | `annualQuotaDays` (`10`), `carryForwardLimit: 0`, `requiresDocument: true` |
| **Earned Leave (EL)** | Earned at **`1/30`th of actual service + `1/3`rd of duty performed during vacation**, accumulating up to **300 days** (`ugc.gov.in`); college teachers vs non-vacation faculty often differ in accrual rates. | `accrualMode` (`FIXED_ANNUAL` vs `MONTHLY_PRO_RATA` vs `SERVICE_FRACTION`), `maxAccumulationDays` (`300`), `carryForwardCap`, `minNoticeDays` (e.g. `7`) |
| **Medical / Half-Pay Leave (HPL) & Commuted Leave** | Permanent faculty credited **20 days HPL per completed year of service** (`ugc.gov.in`); HPL can be commuted (2 HPL days = 1 full-pay Medical day) with a medical certificate; no pre-notice possible for emergencies. | `annualQuotaDays` (`10` or `20`), `deductionMultiplier` (`1.0` or `0.5`), `allowRetroactive: true`, `maxRetroactiveDays` (`3`–`7`), `requireDocAfterDays` (`>= 2` days) |
| **Maternity / Paternity / Child Care Leave (CCL)** | Governed by central/state civil service statutes adopted by the university (e.g., 180/26-week Maternity, 15-day Paternity, multi-month CCL; long duration exceeds HOD delegation). | `genderEligibility` (optional), `approvalChain: ['HOD', 'ADMIN']` (two-tier HOD + Dean/Registrar), `longLeaveThresholdDays` |
| **Compensatory Off (Comp-Off)** | Earned when working a scheduled compensatory teaching day, weekend admission duty, or holiday exam invigilation. | `earnedFromAttendanceOrOverride: true`, `expiryDays` (e.g. `90` days) |
| **Extraordinary / Leave Without Pay (LWP / LOP)** | Uncapped or high-cap leave when paid balances are exhausted; impacts payroll/HR export. | `isPaid: false`, `allowNegativeBalanceFallback: true`, `approvalChain: ['HOD', 'ADMIN']` |

#### Half-Day, Period-Wise Leave & The "Sandwich Rule"
1. **Granularity**: Colleges need three selectable durations (configured per leave type):
   - **Full Day** (`1.0` unit/working day).
   - **Half Day (`FIRST_HALF` / `SECOND_HALF`)** (`0.5` unit): Splits at the lunch/mid-day break configured in `Institution.timeConfig.breaks` (or `Math.floor(slotsPerDay / 2)` when no explicit midpoint break is named), ensuring morning classes (`slots < splitSlot`) vs afternoon classes (`slots >= splitSlot`) are targeted accurately for substitution!
   - **Period-Wise / Short Leave** (optional, enabled per leave type, e.g. `OD` for a 2-hour Ph.D. viva or medical clinic): Deducts either exact hours/fractional day (e.g., `coveredSlots / totalSlotsOnDay`) or counts toward an institutional monthly short-leave allowance, flagging *only* the selected timetable slots for substitution.
2. **The Sandwich Rule (`ugc.gov.in` vs Institutional Ordinances)**:
   - As verified above, central UGC statutory rules count enclosed Sundays/holidays **out** of Casual Leave, whereas many state/private college HR manuals explicitly enable a **Sandwich Rule** (`sandwichhab`: if working days immediately *before* AND *after* an intervening weekend/holiday are covered by leave — whether in one request or adjacent back-to-back leave requests — the intervening `WEEKLY_OFF` and/or `HOLIDAY` days are also counted as leave days).
   - Because both models exist in active Indian and international colleges, **ChronosAI must implement the Sandwich Rule per `LeaveTypeConfig` via explicit policy enums**:
     - `NONE`: Only working/half-working teaching days inside `[fromDate, toDate]` count (UGC Casual Leave default).
     - `ENCLOSED_ONLY`: Intervening weekly offs / holidays strictly *between* leave days inside the span count when both bounding ends are leave days (configurable whether abutting adjacent leave requests triggers it).
     - `ENCLOSED_AND_ADJACENT`: Strict corporate/private college mode counting enclosed non-working days across the request.

### 3.3 Substitution / Arrangement Workflows & Fairness Constraints

Verified against academic ERP patterns and ChronosAI's existing `TimetableSlot` / `Educator` schema:
- **Never Mutate Solved Base Timetable**: Substituting for a 3-day fever must *not* trigger OR-Tools CP-SAT re-solving or edit `TimetableSlot` (which represents the semester master). Instead, approved leave produces **`SubstitutionAssignment` (backed by date-specific schedule overlays + synchronized `CalendarDayException` records)** tied to `{ dateKey, period, sessionId, originalEducatorId, substituteEducatorId }`.
- **Two Workflows Required (Configurable per Institution)**:
  1. **Teacher-Proposed Mutual Swap / Coverage**: While applying for planned CL/OD, a teacher can optionally propose a consenting colleague (`proposedSubstituteEducatorId`), with configurable **Substitute Acceptance** (auto-accept if pre-agreed or `AWAITING_ACCEPTANCE` -> HOD final sign-off).
  2. **HOD-Assigned Arrangement (Post-Approval Queue)**: After or simultaneously with HOD approval, the HOD dashboard shows every uncovered session of the absent teacher alongside a **Ranked Candidate Engine**.
- **Ranked Candidate Scoring & Hard Constraints**:
  - **Hard Exclusions (Must be zero conflict)**: Exclude any candidate who on `(dateKey, period)` already has: (a) a regular `TimetableSlot`, (b) an `ExamTimetable` invigilation duty, (c) an approved `LeaveRequest` (covering that half/slot), (d) an existing `SubstitutionAssignment`, or (e) a blocked `unavailableSlots` preference (unless HOD explicitly overrides soft preference).
  - **Fairness & Pedagogical Scoring Weights (Configurable per Institute)**:
    - *Same Department Match* (`+30`): Keeps syllabus continuity within `departmentId`.
    - *Course / Subject Qualification Match* (`+40`): Checks `educator.qualifiedCourseIds` or already teaches `courseId` to another section.
    - *Cohort Familiarity* (`+20`): Candidate already teaches `cohortId` (students know them; lower disruption).
    - *Load Fairness Guardrail*: Penalize exceeding `maxHoursPerDay`, `maxHoursPerWeek`, `maxSubstitutionsPerWeek` (e.g., default `3`), or creating **3+ consecutive hours** (`backToBackPenalty`). Sort lowest `substitutionsServedThisTerm` highest!
    - *Lab / Practical Rule*: Contiguous `sessionDuration >= 2` PRACTICAL sessions can be matched to a lab-qualified colleague or split-covered/flagged for lab-co-instructor if department allows.

### 3.4 Offline Sync & Tokenized ICS Calendar Subscriptions

- **Mobile Offline Architecture (`expo-sqlite` + TanStack Query / local sync cursor)**:
  - Cache key read datasets per authenticated `userId` in SQLite: active profile/tokens (`SecureStore`), `institution.timeConfig` + `logoUrl`, ±30-to-180 day `projection` days & sessions, year calendar days, leave balances, leave requests, and notifications.
  - Attach `calendarVersion` (`cal:ver:{institutionId}` integer from Redis) + `ETag` to `GET /api/v1/teacher/me/bootstrap` or `/me/timetable` so opening the app triggers a tiny delta check rather than re-downloading unchanged weeks.
  - **Offline Write Queue**: Allow queueing leave applications or cancellation drafts offline using a client-generated **`Idempotency-Key` (UUID v4)** so flaky campus Wi-Fi retries never create duplicate leave requests.
- **ICS Subscription Feeds (RFC 5545)**:
  - Teachers frequently sync classes into Google Calendar, Apple Calendar, or Outlook. Since calendar apps cannot pass interactive Bearer headers, ChronosAI should expose a **per-educator tokenized subscription URL** (`GET /api/v1/calendar/feed/teacher/:token.ics`) storing only `SHA-256(token)` on `Educator.icsFeedTokenHash`, revocable/rotatable by one tap in the app, emitting RFC 5545 `VEVENT`s for teaching sessions (adjusted for holidays, exams, approved leaves, and active substitutions) with `TZID` from `Institution.timezone` and `X-PUBLISHED-TTL:PT1H`.

### 3.5 Push Notifications (FCM HTTP v1 & APNs)

Verified from official Google Firebase & Apple documentation:
- **Protocol**: Google deprecated Legacy FCM HTTP; **FCM HTTP v1 API** (authenticated via Google Cloud OAuth 2.0 Service Account JSON) is mandatory.
- **Cost & Quota**: Firebase Cloud Messaging is **$0 free across both Spark and Blaze plans** with **no per-message fee** (`firebase.google.com`), subject to a generous default downstream throughput quota of **600,000 messages/minute per project** (handling `429 RESOURCE_EXHAUSTED` + `Retry-After` cleanly).
- **iOS Routing**: FCM dispatches upstream to Apple Push Notification service (**APNs**) using an uploaded **`.p8` APNs Authentication Key** from the Apple Developer account.
- **Android 13+ Permission Mandate**: Starting **Android 13 (API level 33)**, apps must declare and programmatically request runtime permission `POST_NOTIFICATIONS` and configure explicit Android Notification Channels (e.g., `leave_updates`, `substitution_alerts`, `schedule_changes`).
- **Privacy on Lock Screen**: Push payloads must avoid leaking sensitive medical diagnosis/notes in lock-screen previews (send neutral titles like *"Leave request approved"* / *"New substitution duty: Thu 10:00 AM"* + deep link ID; fetch full detail over authenticated TLS).

### 3.6 Global Mobile OS Market Share & Minimum OS Baseline

Verified from StatCounter Global Stats, `apilevels.com` (`composables.com` 2026 distribution dataset), and Expo SDK release baselines:
- **Global Platform Split**: **Android ~68%–72%** vs **iOS ~28%–32%** globally (note: in Indian colleges—reflected by ChronosAI's `'Asia/Kolkata'` default timezone—Android typically exceeds 85% of faculty handsets, while institutional leadership and some departments carry iPhones).
- **Android Version Cumulative Reach (Late 2026 dataset)**:
  - **Android 10 (API 29)**: ~5.7% individual, **93.9% cumulative reach**.
  - **Android 11 (API 30)**: ~10.5% individual, **88.2% cumulative reach**.
  - **Android 13 (API 33)**: ~11.8% individual, **68.1% cumulative reach**.
  - **Android 14 (API 34)**: ~15.3% individual, **56.3% cumulative reach**.
  - **Android 15 (API 35)**: ~14.7% individual, **41.0% cumulative reach**.
  - **Android 16 (API 36)**: ~25.4% individual, **26.3% cumulative reach**.
  - **Recommendation**: Set `minSdkVersion: 29` (**Android 10**) or `28` (**Android 9** — Expo supports down to API 24, giving > 96% reach while keeping modern TLS 1.3 & Scoped Storage), and **`targetSdkVersion: 36` / `compileSdkVersion: 36`** to comply with Google Play's new-app requirement (Android 16 / API 36; Android 15 / API 35 minimum for existing apps).
- **iOS Baseline**:
  - **Expo SDK 54 & 55** set baseline deployment target at **iOS 15.1+** (with SDK 56 planned to move to iOS 16.4). iOS 15/16 collectively hold small legacy tail share while newer iOS versions capture the vast majority of active iPhones (`iosref.com`).
  - **Recommendation**: Target **iOS 15.1+** (or **16.0+**) for runtime compatibility, and build with **Xcode 26 / iOS 26 SDK** via cloud CI to satisfy Apple's mandatory submission rule effective **April 28, 2026**.

---

## 4. 0.3 Mobile Technology, Build/CI, Store & Distribution Strategy

### 4.1 Framework Comparison & Recommendation

| Criterion | **React Native + Expo (SDK 54/55, New Architecture)** ✅ Recommended | Flutter (Dart) | Native Kotlin (Android) + Swift (iOS) | Capacitor / Installable PWA |
| :--- | :--- | :--- | :--- | :--- |
| **Code Sharing with ChronosAI** | **Very High**: Direct workspace import of `@chronosai/shared-types` (Zod v4 schemas, TS types, shared UTC date/time utils, leave rule calculators). | **Low**: Must rewrite or code-gen all Zod schemas & date logic in Dart (duplicate validation drift risk). | **Zero**: Three separate codebases (TS web, Kotlin, Swift). | **Highest UI reuse**, **poor native ergonomics**: iOS WebKit PWA push requires home-screen install + manual friction; Keychain/biometric lock and SQLite limits are brittle. |
| **Team & Stack Fit** | Web frontend is already **React 19 + TypeScript 5.7 + Vite**. Same engineers can maintain web + mobile. | Requires separate Dart/Widget skill track. | Requires 2 specialist mobile teams (`2×` engineering cost). | Same TS/React, but compromises native feel & background notifications. |
| **Windows Host Buildability** | **Excellent**: Android APK/AAB builds locally on Windows via Gradle/Docker or cloud; iOS IPA builds cleanly from Windows CLI using **Expo EAS Build** (`eas build -p ios`). | Good with Codemagic, though local iOS dev impossible without macOS; no shared TS types. | Very poor on Windows (cannot edit/preview SwiftUI/Xcode storyboards cleanly). | Easy for web, painful for iOS IPA signing from Windows. |
| **Native Security & Offline** | Mature **New Architecture (Fabric + TurboModules)**: `expo-secure-store` (Keychain / EncryptedSharedPreferences), `expo-local-authentication` (FaceID/Biometrics), `expo-sqlite` (JSI). | Mature (`flutter_secure_storage`, `sqflite`). | Best native access, highest maintenance burden. | Weak storage guarantees on iOS Safari (`ITP` evictions if unused 7 days). |
| **OTA Bugfix Velocity** | **EAS Update**: Push critical UI/bug fixes in JS bundle compliant with Apple Guideline 2.5.2 (no new native binaries needed). | No official free Apple-compliant OTA binary JS hotfix equivalent (Shorebird is paid/third-party). | App Review wait required for every fix. | Instant web deploy (subject to cache), weakest native shell. |

**Recommendation**: **React Native + TypeScript + Expo SDK 54/55 (Prebuild / Development Builds + New Architecture enabled)** in a new workspace `apps/mobile` consuming `@chronosai/shared-types`.

### 4.2 Windows-to-iOS Cloud CI/CD Comparison

Because our development workstation runs **Windows**, local Xcode compilation is impossible. All iOS `.ipa` archives (and optionally Android `.aab`/`.apk` release builds) must be compiled on cloud Apple Silicon macOS runners:

| Provider | Free Tier (Verified) | Paid / Over-Quota Pricing | Pros / Cons for ChronosAI |
| :--- | :--- | :--- | :--- |
| **Expo EAS Build + Submit** ✅ Recommended | **15 Android + 15 iOS builds/month** (low-priority queue, 45-min timeout, 1 concurrent macOS build; hard cap prevents surprise bills) | **Starter `$19/mo`** (includes `$45` credit, higher priority, 2 macOS concurrencies); per-build ~$1–$4 after credits; **Production `$199/mo`** (`$225` credit) | Native integration with `app.config.ts`, automated iOS provisioning/certs (`eas credentials`), direct upload to App Store Connect & Play Console (`eas submit`). |
| **GitHub Actions (macOS Runners)** | **100% Free** on public repos; private repos draw from monthly plan allowance (`$12/mo` Free, `$18/mo` Team) | Standard M1 macOS: **`$0.062/min`**; Larger M2 Pro XL: **`$0.102/min`** (macOS pulls ~10× faster than Linux from dollar pool) | Great if repo lives on GitHub and team wants custom Fastlane scripts; requires manual certificate/Fastlane Match maintenance. |
| **Codemagic** | **500 free macOS M2 min/mo** (personal single-user accounts only; 120-min timeout, 1 concurrency) | Pay-as-you-go: **`$0.095/min`** (Mac mini M2), **`$0.114/min`** (M4), `$49/mo` per extra concurrency | Best fallback if leaving Expo ecosystem or migrating to Flutter/Fastlane teams. |

*Practical Note*: Android debug/release `.apk`/`.aab` builds can ALSO run locally on Windows (Android SDK + Java 17) or in GitHub Linux runners (`$0` / cheap) to save cloud macOS/EAS credits strictly for iOS builds and final store releases.

### 4.3 Developer Accounts, Fees, D-U-N-S & Fee Waivers

| Account / Program | Fee | Registration / Verification Requirements | Critical Lead Times & Gotchas |
| :--- | :--- | :--- | :--- |
| **Apple Developer Program (Organization)** ✅ Recommended | **`$99 USD / year`** *(Waivable — see below!)* | Legal entity, active **D-U-N-S Number** (free via Dun & Bradstreet), public domain website matching org, Apple ID with 2FA. | **D-U-N-S matching takes ~5+ business days**. **Fee Waiver**: Accredited educational institutions, nonprofits, and government entities qualify for a **$0 fee waiver** if distributing **free apps with zero in-app purchases** (request *before* paying at enrollment). |
| **Apple Developer Program (Individual)** | `$99 USD / year` | Government photo ID; no D-U-N-S needed. | Lists a personal individual's legal name on the App Store rather than the college/vendor name; lacks team RBAC roles & Custom Apps transfer clarity. |
| **Apple Developer Enterprise Program** | `$299 USD / year` | Strict legal verification + large org size requirements; in-house MDM/internal distribution only. | **Not eligible for fee waivers**; Apple heavily restricts Enterprise accounts and rejects general multi-tenant SaaS use cases. |
| **Google Play Console (Organization)** ✅ Recommended | **`$25 USD` one-time** | Valid 9-digit **D-U-N-S Number** + Google Payments profile matching legal name & physical address *character-for-character*. | D-U-N-S verification can take **up to 30 days**. Legal name/address/support email are publicly displayed on Play Store listing. **Exempt from the 12-tester / 14-day closed testing gate.** |
| **Google Play Console (Personal, post-Nov 13, 2023)** | `$25 USD` one-time | Government ID + **Mandatory Closed Test**: **>= 12 opted-in testers continuously for 14 days** before production release access is even reviewable. | **Avoid for institutional rollout**: delays launch by 2+ weeks and requires recruiting engaged opt-in Google testers. |

### 4.4 App Distribution Strategies

| Channel | Best Used For | Key Mechanics & Verified Limits |
| :--- | :--- | :--- |
| **A. Public Store + Institutional Unlisted Option** ✅ Primary SaaS Recommendation | Multi-tenant ChronosAI app (`com.chronosai.teacher`) where **one binary serves all tenant colleges** (teachers log in with institutional email, and branding/logo loads dynamically from `/auth/me`). | **Google Play Production** (`$25`, Organization account = no 12-tester gate). **Apple App Store**: Either public listing OR **Unlisted App** (hidden from search/charts, installable only via direct link shared by college admins to teachers; still undergoes standard Apple App Review). |
| **B. Private Enterprise B2B** | White-label or strictly closed campus distribution per institution with corporate MDM. | **Apple Custom Apps** (distributed privately via **Apple Business Manager / Apple School Manager Organization ID**, hidden from public App Store, no user count limit) + **Managed Google Play Private Apps** (pushed via organization EMM/MDM). Requires every customer college to enroll in ABM/ASM or MDM — high IT friction for typical colleges. |
| **C. Internal Pilot / Beta Track** | Phase 5 staging & 1-semester college pilot before public release. | **TestFlight**: up to **100 internal team testers** + up to **10,000 external testers** via link/email; **builds expire every 90 days**. **Google Play Internal Testing**: up to **100 testers** with near-instant availability. **Direct Android APK**: sideloadable on Android campus Wi-Fi for rapid pilot testing (requires enabling "Install unknown apps"; unsuitable as long-term primary distribution because Play Protect warnings & no auto-updates). |
| **D. Zero-Install Web Fallback (Existing)** | Teachers without smartphones, Windows laptops, or BYOD devices opting out of app install. | Enhance existing `/app/teacher` responsive web portal (`TeacherDashboardPage.tsx`) so 100% of mobile features work identically in mobile/desktop browsers! |

### 4.5 Store Compliance Checklist (Apple App Store & Google Play)

To pass first-try review on both stores:
1. **Account Deletion Mandate (Apple Guideline 5.1.1(v) + Google Play Policy)**:
   - Because teachers receive accounts managed by their institute (not public open self-signup inside the mobile app), Apple normally treats B2B/education employer-provisioned accounts differently *only if* clearly documented in App Review Notes **AND** preferably accompanied by an **in-app account deactivation / deletion request flow** (e.g., *"Request Account Deletion / Data Erasure"* in Profile Settings that marks personal device tokens/push tokens deleted immediately and queues/notifies the Institution Admin to unlink `User` while preserving immutable institutional audit/past-timetable attribution, PLUS a public web URL `/account-deletion` hosted on the ChronosAI domain explaining what data is erased vs institutionally retained). Implementing both satisfies strict reviewers on both Apple and Google without guesswork!
2. **Minimum SDK & Toolchain Targets (2026 Mandates)**:
   - **Apple**: Starting **April 28, 2026**, App Store Connect requires **Xcode 26** and **iOS 26 SDK** (handled cleanly by Expo EAS Build images using `sdk-54`/`sdk-55` + updated Xcode builder image).
   - **Google Play**: New apps/updates must target **Android 16 (API 36)** (existing apps API 35+); ChronosAI will configure `targetSdkVersion: 36` / `compileSdkVersion: 36`.
3. **App Tracking, Privacy Manifest & Data Safety**:
   - Declare **zero cross-app ad tracking** (no IDFA / NSUserTrackingUsageDescription prompt needed).
   - Bundle Apple `PrivacyInfo.xcprivacy` declaring Required Reason APIs (`UserDefaults`, file timestamps, disk space used by SQLite/Expo).
   - Complete Google Play Data Safety disclosing: Name, Institutional Email, Device Push Token, Leave Reasons/Optional Medical PDFs (encrypted in transit via TLS, optional user-submitted, not shared with third-party data brokers).
4. **Runtime Permissions & Just-In-Time Prompts**:
   - Android `POST_NOTIFICATIONS` (API 33+), `UNUserNotificationCenter` (iOS), Photo/Document Picker (`expo-document-picker` / `expo-image-picker` using system OS pickers so **broad `READ_EXTERNAL_STORAGE` / photo library permission is unnecessary!**), Biometric FaceID/TouchID (`NSFaceIDUsageDescription` explaining *"Unlock your ChronosAI teacher schedule quickly"*).
5. **App Review Sandbox Credentials**:
   - Provide Apple/Google reviewers with a permanent, seeded non-2FA demo teacher account (`reviewer.teacher@demo.chronosai.edu`) inside App Store Connect / Play Console Review Notes so reviewers can inspect `Today`, `Timetable`, `Calendar`, and `Leave` immediately without failing login.
6. **OTA Policy Boundary (Apple 2.5.2)**:
   - Use EAS Update **strictly** for bug fixes, copy corrections, and layout tweaks—never to introduce unreviewed capabilities or hidden roles.

### 4.6 Key Risks & Mitigations

| Risk | Severity | Mitigation |
| :--- | :--- | :--- |
| **Apple/Google D-U-N-S & Organization Verification Delay (up to 30 days on Google)** | High | Start D-U-N-S lookup & Apple/Google Org registration **in parallel during Phase 2** rather than waiting until Phase 5 build completion. |
| **Teacher Account Deletion vs Historical Timetable Integrity** | High | Never cascade-delete `Educator` or past `TimetableSlot` / `AuditLog` records when a teacher requests deletion; delete `RefreshToken`s, push tokens, PII email/password (`User` soft/anonymized unlink), and retain anonymized institutional `Educator` label. |
| **Notification Delivery When Email (SMTP) Is Unconfigured** | Medium | Treat **In-App Notification Center + Push (FCM/APNs)** as primary reliable channels, with **optional `SMTP` adapter** if configured; surface pending queue counts clearly on HOD Dashboard badges. |
| **Time-Zone & DST Drift Between Mobile Local Clock & Campus Clock** | High | Always evaluate calendar day keys (`YYYY-MM-DD`) and slot times using **`Institution.timezone`** (not device OS timezone when a teacher travels abroad during vacation!). |
| **Substitution Double-Booking Under Concurrent HOD Approvals** | High | Enforce a compound unique MongoDB index `{ institutionId: 1, substituteEducatorId: 1, dateKey: 1, period: 1, status: 1 }` (partial filter on active status `ASSIGNED`/`ACCEPTED`) plus Mongo transaction or optimistic lock during approval/assignment. |
| **Leave Policy Complexity Breaking Existing Seeded Setup** | Medium | Leave management is **100% opt-in**: seed sensible default policies lazily per institution (`CL 8, SL/Med 10, DL 30, EL 15, LWP`), ensure zero UI noise if disabled, and allow coordinators/HODs to customize/toggle per institute. |

### 4.7 Confirmed Decisions & What You Need to Prepare (Pre-Launch Checklist)

All six architectural decisions are **locked**:
1. **Distribution (`ChronosAI` / `com.chronosai.teacher`)**: Single shared multi-tenant app; **Google Play Public** + **Apple Unlisted** (direct link at launch, switchable to public later). Login screens include **`institutionCode`** selection/verification, loading institute name, code, and logo dynamically from `Institution` configuration.
2. **Developer Accounts**: Owned by the **ChronosAI Vendor Organization** (D-U-N-S based; **no** educational fee waiver).
3. **Substitution & Approval**: Optional, non-binding peer suggestion validated server-side; peer sees **dates and periods only (never leave type or reason)**; peer decline never blocks HOD and triggers candidate re-ranking. HOD self-leave routes to `ADMIN`; leaves exceeding `multiTierThresholdDays` (default `5`, configurable per institute and per leave type) escalate to `ADMIN` after HOD approval; explicit fallback approver prevents anyone (including `ADMIN`) from approving their own request.
4. **Attachments**: `LEAVE_STORAGE_DIR` scoped disk storage (`5 MB`, PDF/JPG/PNG, magic-byte verified) behind a pluggable `StorageProvider` for Phases 2–5; **S3/R2 private encrypted bucket** with retention & region selection mandated for go-live. Mobile converts **HEIC -> JPEG** and compresses images on-device before upload.
5. **Calendar & Biometrics**: Tokenized revocable ICS feed (`/api/v1/calendar/feed/teacher/:token.ics`) with SHA-256 token storage, rotation, rate limiting, zero leave types/reasons exposed in ICS summaries, and token scrubbing in all access/error logs. Optional biometric app lock starts **disabled** until opted in, enforces password fallback, and invalidates/re-prompts password when OS biometric enrollment changes.
6. **OS Baselines**: `minSdkVersion: 29` (Android 10+), `targetSdkVersion: 36` (Android 16), iOS `16.0` minimum (`deploymentTarget: "16.0"`), built via Xcode 26 / iOS 26 SDK toolchain, reviewed against real device OS telemetry after pilot.

#### What You Need to Prepare (Official Account, Fee & Lead-Time Checklist)

| Preparation Item | Verified Official Requirement & Cost | Estimated Lead Time |
| :--- | :--- | :--- |
| **1. Legal Entity & D-U-N-S® Number** | Register/confirm corporation or LLC legal entity name & exact street address with Dun & Bradstreet (free via Apple D-U-N-S lookup or Google flow; DBAs/trade names rejected). | **5 business days** (Apple lookup) to **up to 30 days** (Google D-U-N-S & Payments match) |
| **2. Domain, Public Website & Brand Email** | Active public website on ChronosAI's registered corporate domain (no placeholder/registrar pages) + domain-matched org email (e.g., `dev@chronosai...`), plus hosted **Privacy Policy** & **`/account-deletion`** URL. | 1–2 days |
| **3. Apple Developer Program (Organization)** | **`$99 USD / year`** (`developer.apple.com`), D-U-N-S verified, Apple Account with 2FA & legal binding authority. Enables team roles + App Store Connect **Unlisted App Request** (once app review passes). | 1–2 weeks after D-U-N-S |
| **4. Google Play Console (Organization)** | **`$25 USD` one-time** (`support.google.com`), D-U-N-S + character-exact Google Payments profile + government ID of authorized rep. **Exempt from the 12-tester / 14-day closed test requirement** (which only applies to post-Nov 13, 2023 personal accounts). | Up to **30 days** verification |
| **5. Firebase Project + APNs `.p8` Key** | Create Firebase project (`$0` Spark/Blaze for FCM HTTP v1 up to 600k msg/min); download Firebase Service Account JSON (`GOOGLE_APPLICATION_CREDENTIALS`) for server & upload Apple APNs `.p8` Auth Key from Apple Developer portal. | Same day (after Apple enrollment) |
| **6. Expo EAS Account & Cloud Build** | Create Expo account (`expo.dev`); Free plan gives **15 Android + 15 iOS cloud builds/mo** (Starter `$19/mo` w/ `$45` credit recommended during release pushes). Configure `eas secret` signing credentials from Windows CLI. | Same day |
| **7. Production S3 / Cloudflare R2 Bucket** | Required before live go-live: create private bucket (`Block Public Access`), enable SSE encryption at rest, lifecycle retention rule, and regional endpoint (`LEAVE_STORAGE_PROVIDER=s3`). | 1 day |

---

## References & Verified Sources

- **Apple Developer Program Fee & Educational Fee Waiver**: Apple Support / Enrollment (`$99/yr`, D-U-N-S requirement for organizations, `$0` fee waiver for accredited educational institutions & nonprofits distributing free apps).
- **Apple Developer Enterprise Program**: Apple Developer (`$299/yr`, internal MDM/employee-only distribution).
- **Apple App Store Review Guidelines 5.1.1(v) (Account Deletion) & 2.5.2 (OTA / Interpreted Code)**: Apple Developer Review Guidelines.
- **Apple Xcode & SDK Mandate (2026)**: Apple Developer News (submissions on/after **April 28, 2026** must be built with **Xcode 26** and iOS 26 SDK or later).
- **Apple Custom Apps & Unlisted Apps / TestFlight**: Apple App Store Connect Help (ABM/ASM Org ID private Custom Apps; direct-link Unlisted Apps; TestFlight 100 internal / 10,000 external testers, 90-day build expiry).
- **Google Play Console Registration, Organization D-U-N-S, Closed Testing & Target API**: Google Play Console Help (`$25` one-time fee; Organization accounts require D-U-N-S and are exempt from personal account **12 testers for 14 consecutive days** closed test rule; Target **API 36** for new apps, **API 35** minimum for existing apps; Data Safety + in-app and external web account deletion URL).
- **Managed Google Play & Play Internal Testing**: Android Enterprise / Play Console Help (100-tester cap on Internal Testing Track; EMM/MDM private organization publishing).
- **Expo EAS Build, Codemagic & GitHub Actions macOS Pricing**: Official vendor pricing schedules (`expo.dev/pricing`, `codemagic.io/pricing`, `docs.github.com` Actions billing).
- **Android API Level Cumulative Distribution**: Android distribution telemetry (`composables.com` / `apilevels.com` late-2026 cumulative dataset) & StatCounter Global Mobile OS Market Share (~68–72% Android / ~28–32% iOS).
- **Expo SDK 52–55 & New Architecture (`expo-secure-store`, `expo-sqlite`, `expo-notifications`)**: Expo official SDK changelogs & Android 13 `POST_NOTIFICATIONS` documentation.
- **Firebase Cloud Messaging HTTP v1 & Quotas**: Google Firebase Pricing (`$0` Spark & Blaze, 600,000 downstream msgs/min default quota, `.p8` APNs key bridging).
- **Higher-Education Academic Leave Regulations**: University Grants Commission (UGC) Model Leave Rules (`ugc.gov.in`, Delhi University Statutes `du.ac.in`: 8 CL, 10 SCL, 30 DL, 1/30th + 1/3rd EL up to 300 days, 20 HPL/yr) & institutional Sandwich Rule guides (`subharti.org`).
