# ChronosAI — Teacher Mobile App, Leave & Substitution Design Specification

**Document**: `docs/TEACHER_APP_DESIGN.md`  
**Phase**: Phase 1 — Architecture, Data Model, Policy Engine, APIs & UX Wireframes  
**Status**: Approved with Confirmed Decisions (Locked for Implementation)  
**Companion Report**: [TEACHER_APP_DISCOVERY.md](./TEACHER_APP_DISCOVERY.md)

---

## Table of Contents
1. [1.1 System Architecture & Data Model](#1-11-system-architecture--data-model)
   - [High-Level Architecture](#11-high-level-architecture)
   - [Entity-Relationship Diagram (ERD)](#12-entity-relationship-diagram-erd)
   - [New & Extended Mongoose Collections & Indexes](#13-new--extended-mongoose-collections--indexes)
   - [Reversible Migration & Backward Compatibility Plan](#14-reversible-migration--backward-compatibility-plan)
   - [Mobile Auth, Storage & Security Trade-Offs](#15-mobile-auth-storage--security-trade-offs)
2. [1.2 Policy Rules, Day Counting, State Machines & Worked Examples](#2-12-policy-rules-day-counting-state-machines--worked-examples)
   - [State Machines (Leave Request, Approvals & Substitutions)](#21-state-machines)
   - [Day-Counting & Sandwich Engine (Worked Examples)](#22-day-counting--sandwich-engine-worked-examples)
   - [Half-Day Split & Period-Wise Session Mapping](#23-half-day-split--period-wise-session-mapping)
   - [Leave Balance Ledger & Holiday/Cancellation Recalculation](#24-leave-balance-ledger--recalculation-rules)
   - [Overlap, Concurrency & HOD Self-Approval Guards](#25-overlap-concurrency--hod-self-approval-guards)
   - [Substitution Ranking & Fairness Algorithm](#26-substitution-ranking--fairness-algorithm)
3. [1.3 API Specifications (`/api/v1`)](#3-13-api-specifications-apiv1)
   - [Auth, Multi-Device Sessions, Push & Account Deletion](#31-auth-multi-device-sessions-push--account-deletion)
   - [Enhanced Teacher Self-Service & ICS Calendar Feed](#32-enhanced-teacher-self-service--ics-calendar-feed)
   - [Leave Policies, Balances, Preview, Applications & Attachments](#33-leave-policies-balances-preview-applications--attachments)
   - [HOD/Admin Approvals, Peer Requests, Substitutions & Notifications](#34-hodadmin-approvals-peer-requests-substitutions--notifications)
4. [1.4 UX Flows & Screen Wireframes](#4-14-ux-flows--screen-wireframes)
   - [Design System Alignment (`DESIGN.md`)](#41-design-system-alignment)
   - [Mobile App Screens (iOS & Android — Phase 3)](#42-mobile-app-screens-phase-3)
   - [Web Admin / HOD & Teacher Portal Screens (Phase 4)](#43-web-admin--hod--teacher-portal-screens-phase-4)
5. [1.5 Phased Delivery Roadmap (Post-Approval)](#5-15-phased-delivery-roadmap-post-approval)

---

## 1. 1.1 System Architecture & Data Model

### 1.1 High-Level Architecture

```
+---------------------------+        +----------------------------------+
| Web SPA (React 19 + Vite) |        | Teacher Mobile (Expo SDK 54/55)  |
| - Admin/HOD Approvals UI  |        | - Today / Timetable / Calendar   |
| - Leave Policy Settings   |        | - Leave Apply + Offline SQLite   |
| - Teacher Web Fallback    |        | - Push Notifications + ICS Link  |
| Auth: httpOnly Cookies    |        | Auth: Bearer JWT + SecureStore   |
+-------------+-------------+        +----------------+-----------------+
              | HTTPS (TLS 1.3)                       | HTTPS (TLS 1.3)
              +-------------------+-------------------+
                                  v
              +---------------------------------------+
              |  ChronosAI Express API (apps/server)  |
              |  - @chronosai/shared-types (Zod+Dates)|
              |  - LeaveRulesEngine & BalanceLedger   |
              |  - SubstitutionRanker (conflict-free) |
              |  - CalendarProjectionService (overlay)|
              |  - NotificationDispatcher (Async Job) |
              +-------+---------------+---------------+
                      |               |
         +------------+----+     +----+-------------+
         v                 v     v                  v
  +------------+    +-----------+----+     +-------------------+
  | MongoDB 7  |    | Redis 7.4      |     | FCM HTTP v1/APNs  |
  | Multi-Ten  |    | cal:ver cache  |     | + Optional SMTP   |
  +------------+    | rate-limits    |     +-------------------+
                    +----------------+
                                           +-------------------+
  Note: Google OR-Tools Solver remains     | Scoped Storage    |
  100% untouched; substitutions overlay    | (LEAVE_STORAGE)   |
  on top of TimetableSlots at runtime.     +-------------------+
```

**Core Architectural Invariants**:
1. **Immutable Base Timetable**: Approved leaves and substitutions **never mutate `TimetableSlot` rows** and **never force OR-Tools CP-SAT regeneration**. All date-specific teaching adjustments layer cleanly inside `CalendarProjectionService.resolveDateRange()`.
2. **Skippable Teacher Accounts Intact**: An `Educator` without a `User` login (`userId === undefined`) remains fully valid in onboarding, solving, exams, and even as an assigned substitute (recorded against `substituteEducatorId`; push dispatch simply skips when no active device exists).
3. **Single Source of Truth (`Institution`)**: Period start/end timings, lunch/mid-day break split (`timeConfig`), weekly half-day/2nd-Saturday offs (`workingWeekConfig`), and `logoUrl` are read from `Institution` across API, PDF, web, and mobile.
4. **Shared Pure Contracts (`@chronosai/shared-types`)**: Zod v4 validation schemas, UTC date-key utilities (`dateKeys.ts`), slot-clock math, and leave preview calculators live in `@chronosai/shared-types` so server, web SPA, and Expo mobile execute identical validation and time arithmetic.

---

### 1.2 Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    Institution ||--o{ Department : has
    Institution ||--o{ AcademicYear : configures
    Institution ||--o{ Educator : employs
    Institution ||--o{ User : authenticates
    Institution ||--o{ LeavePolicyConfig : defines
    Institution ||--o{ LeaveRequest : scopes
    Institution ||--o{ Notification : dispatches

    Department ||--o{ Educator : groups
    Educator ||--o| User : "optional 1:1 login"
    User ||--o{ RefreshToken : holds
    User ||--o{ DevicePushToken : registers
    User ||--o{ Notification : receives

    AcademicYear ||--o{ Term : contains
    AcademicYear ||--o{ CalendarEvent : schedules
    AcademicYear ||--o{ LeaveBalance : "annual ledger"

    Educator ||--o{ LeaveBalance : owns
    Educator ||--o{ LeaveRequest : submits
    Educator ||--o{ TimetableSlot : teaches
    Educator ||--o{ SubstitutionAssignment : "covers / is covered"

    LeavePolicyConfig ||--o{ LeaveBalance : governs
    LeavePolicyConfig ||--o{ LeaveRequest : rules

    LeaveRequest ||--o{ SubstitutionAssignment : "requires coverage for"
    TimetableSlot ||--o{ SubstitutionAssignment : "date-specific overlay"
    SubstitutionAssignment ||--o| CalendarDayException : "syncs projection"
```

---

### 1.3 New & Extended Mongoose Collections & Indexes

All new collections register `tenantScopingPlugin` (tenant-first compound indexes starting with `institutionId: 1`).

#### A. Extensions to Existing Schemas (100% Additive & Backward Compatible)

1. **`Educator` (`apps/server/src/models/Educator.ts`)** — new optional fields:
   - `employmentType?: 'PERMANENT' | 'CONTRACT' | 'VISITING' | 'ADJUNCT'` (default `'PERMANENT'`)
   - `designation?: string` (max 80 chars, e.g., `'Assistant Professor'`)
   - `joiningDate?: Date` (optional, used for pro-rata accrual)
   - `leaveEligible: boolean` (default `true`)
   - `icsFeedTokenHash?: string` (SHA-256 hash of revocable read-only `.ics` subscription token)
   - `icsFeedEnabled: boolean` (default `false`)
   - *Index*: `{ icsFeedTokenHash: 1 }` (`unique: true`, `partialFilterExpression: { icsFeedTokenHash: { $type: 'string' } }`) — enables O(1) tokenized `.ics` lookup cleanly alongside `skipTenantScoping: true`.

2. **`Institution` (`apps/server/src/models/Institution.ts`)** — new optional config block:
   - `leaveSettings?: { enabled: boolean; requireSubstituteBeforeApproval: boolean; allowTeacherPeerProposal: boolean; peerAcceptanceRequired: boolean; maxSubstitutionsPerEducatorPerWeek: number; maxConsecutiveHoursAfterSub: number; hodLeaveApproverRole: 'ADMIN'; fallbackApproverUserId?: string; multiTierThresholdDays: number; halfDaySplitSlot?: number; substitutionWeights: { sameDepartment: number; qualifiedCourse: number; cohortFamiliarity: number; lowWeeklyLoad: number; equityPenaltyPerSub: number; } }`
  - *Self-Approval Fallback Rule*: `fallbackApproverUserId` (or another distinct `ADMIN` account within the institution) handles leave approvals whenever the applicant *is* an `ADMIN` or no distinct HOD exists—guaranteeing zero self-approval across every role including `ADMIN`.
   - *Default behavior*: When absent, service layer uses calibrated defaults (`enabled: true`, `allowTeacherPeerProposal: true`, `maxSubstitutionsPerEducatorPerWeek: 4`, `hodLeaveApproverRole: 'ADMIN'`).

3. **`RefreshToken` (`apps/server/src/models/RefreshToken.ts`)** — additive session metadata:
   - `deviceId?: string` (client-generated UUID stored in `SecureStore`, max 64 chars)
   - `deviceName?: string` (e.g., `'Pixel 8 Pro'`, `'iPhone 15'`, max 100 chars)
   - `platform?: 'web' | 'android' | 'ios'` (default `'web'`)
   - `appVersion?: string` (max 32 chars)
   - `lastUsedAt?: Date`
   - *Index*: `{ institutionId: 1, userId: 1, deviceId: 1 }`

4. **`AuditLog` (`apps/server/src/models/AuditLog.ts` & `packages/shared-types/src/auditLog.ts`)** — extend `AuditAction` enum:
   - `LEAVE_POLICY_SAVED`, `LEAVE_REQUEST_SUBMITTED`, `LEAVE_REQUEST_APPROVED`, `LEAVE_REQUEST_REJECTED`, `LEAVE_REQUEST_CANCELLED`, `LEAVE_PEER_RESPONDED`, `SUBSTITUTION_ASSIGNED`, `SUBSTITUTION_CANCELLED`, `ICS_FEED_ROTATED`, `DEVICE_REVOKED`, `ACCOUNT_DELETION_REQUESTED`.

#### B. New Collection: `DevicePushToken`
Stores push routing per `(userId, deviceId)` cleanly across 7-day `RefreshToken` rotations:
- Fields: `{ institutionId, userId, educatorId?, deviceId, deviceName, platform: 'android' | 'ios', provider: 'FCM', pushToken, pushEnabled: boolean, appVersion, lastSeenAt, revokedAt? }`
- Indexes:
  - `{ institutionId: 1, userId: 1, deviceId: 1 }` (`unique: true`)
  - `{ institutionId: 1, educatorId: 1, pushEnabled: 1 }` (fast fanout when substituting or publishing updates)
  - `{ pushToken: 1 }` (for token invalidation when FCM returns `UNREGISTERED`)

#### C. New Collection: `LeavePolicyConfig`
Configurable per institution (never hardcoded):
- Fields:
  - `institutionId: ObjectId` (required)
  - `code: string` (`'CL' | 'EL' | 'SL' | 'DL' | 'SCL' | 'RH' | 'COMP_OFF' | 'MATERNITY' | 'PATERNITY' | 'LWP'` or custom uppercase `'A-Z0-9_'` up to 24 chars)
  - `name: string` (e.g., `'Casual Leave'`)
  - `category: 'CASUAL' | 'MEDICAL' | 'EARNED' | 'DUTY' | 'RESTRICTED_HOLIDAY' | 'COMP_OFF' | 'PARENTAL' | 'UNPAID' | 'OTHER'`
  - `isActive: boolean` (default `true`)
  - `isPaid: boolean` (default `true`)
  - `annualQuotaDays: number` (min `0`, max `365`; `0` with `isUncapped: true` for LWP)
  - `isUncapped: boolean` (default `false`)
  - `accrualMode: 'FIXED_ANNUAL' | 'MONTHLY_PRO_RATA' | 'ON_DEMAND_EARNED'`
  - `allowCarryForward: boolean`, `maxCarryForwardDays: number`, `maxAccumulationDays: number`
  - `allowHalfDay: boolean` (default `true`), `allowPeriodWise: boolean` (default `false`)
  - `sandwichMode: 'NONE' | 'ENCLOSED_ONLY' | 'ENCLOSED_AND_ADJACENT'` (default `'NONE'`)
  - `includeHalfWorkingDayAs: 'HALF' | 'FULL'` (default `'FULL'` unless leave spans only 0.5 day)
  - `countsHalfDayThresholdMinutes?: number`
  - `minNoticeDays: number` (default `0`, e.g. `2` for planned EL, `0` for CL/Medical)
  - `allowRetroactive: boolean` (default `false`; `true` for SL/CL emergency), `maxRetroactiveDays: number` (default `3`)
  - `maxConsecutiveDays?: number` (e.g., `3` for CL)
  - `requiresDocument: boolean` (`false`), `requireDocumentAfterDays?: number` (e.g. Medical > `2` days requires certificate)
  - `requiresMatchingRestrictedHoliday: boolean` (`true` for `RH`)
  - `multiTierThresholdDaysOverride?: number` (optional per-leave-type escalation threshold overriding `Institution.leaveSettings.multiTierThresholdDays`, default `5`)
  - `approvalChain: Array<'HOD' | 'ADMIN'>` (default `['HOD']`; if `countedDays > effectiveThresholdDays`, automatically escalates to `'ADMIN'` after `'HOD'` approval)
  - `allowCombineWithCodes: string[]` (e.g., UGC rule: CL cannot combine with EL, allowed with RH/SCL)
  - `eligibleEmploymentTypes: string[]` (empty = all)
  - `sortOrder: number`
- Indexes:
  - `{ institutionId: 1, code: 1 }` (`unique: true`)
  - `{ institutionId: 1, isActive: 1, sortOrder: 1 }`

#### D. New Collection: `LeaveBalance`
Explicit per-teacher, per-academic-year ledger eliminating drift from sum scans:
- Fields:
  - `institutionId: ObjectId`, `academicYearId: ObjectId`, `educatorId: ObjectId`, `policyId: ObjectId`, `leaveCode: string`
  - `openingDays: number` (carry-forward + initial grant)
  - `accruedDays: number` (pro-rata or comp-off credits earned mid-year)
  - `adjustmentDays: number` (admin manual credit/debit with reason audit)
  - `pendingDays: number` (held by `PENDING_*` requests; `>= 0`)
  - `usedDays: number` (consumed by `APPROVED` / partially consumed requests; `>= 0`)
  - `version: number` (optimistic concurrency version incremented atomically alongside `$inc`)
- Virtual / Computed Invariant:
  - `availableDays = openingDays + accruedDays + adjustmentDays - pendingDays - usedDays` (must remain `>= 0` unless policy allows negative/LWP fallback).
- Indexes:
  - `{ institutionId: 1, academicYearId: 1, educatorId: 1, leaveCode: 1 }` (`unique: true`)

#### E. New Collection: `LeaveRequest`
- Fields:
  - `institutionId`, `academicYearId`, `termId?`, `educatorId`, `departmentId`
  - `submittedByUserId: ObjectId`
  - `leaveCode: string`, `policyId: ObjectId`
  - `fromDateKey: string` (`YYYY-MM-DD`), `toDateKey: string` (`YYYY-MM-DD`)
  - `startDate: Date`, `endDate: Date` (UTC midnights matching `dateKeys.ts`)
  - `durationMode: 'FULL_DAY' | 'HALF_DAY' | 'PERIOD_WISE'`
  - `halfDaySession?: 'FIRST_HALF' | 'SECOND_HALF'` (when `durationMode === 'HALF_DAY'`)
  - `periodSelections?: Array<{ dateKey: string; periods: number[] }>` (when `durationMode === 'PERIOD_WISE'`)
  - `dayBreakdown: Array<{ dateKey: string; dayStatus: string; baseWeight: number; countedWeight: number; reason: 'WORKING_DAY' | 'HALF_WORKING_DAY' | 'HOLIDAY_EXCLUDED' | 'WEEKLY_OFF_EXCLUDED' | 'SANDWICH_HOLIDAY' | 'SANDWICH_WEEKLY_OFF' | 'EXAM_DAY' | 'PERIOD_WISE'; impactSlotCount: number }>`
  - `countedDays: number` (sum of `countedWeight`, e.g., `1.5`, `2.0`, `0.25`)
  - `reason: string` (min 5, max 1000 chars)
  - `contactDuringLeave?: string`
  - `attachments: Array<{ attachmentId: string; fileName: string; mimeType: string; sizeBytes: number; storageKey: string; uploadedAt: Date }>`
  - `proposedSubstituteEducatorId?: ObjectId`
  - `peerAcceptanceStatus: 'NOT_APPLICABLE' | 'PENDING_PEER' | 'ACCEPTED' | 'DECLINED'`
  - `peerRespondedAt?: Date`, `peerNote?: string`
  - `status: 'PENDING_PEER' | 'PENDING_HOD' | 'PENDING_ADMIN' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'WITHDRAWN'`
  - `currentApproverRole?: 'HOD' | 'ADMIN'`
  - `approvals: Array<{ stepRole: 'HOD' | 'ADMIN'; decision: 'APPROVED' | 'REJECTED'; decidedByUserId: ObjectId; decidedAt: Date; remarks?: string }>`
  - `impactedSessionCount: number`
  - `coveredSessionCount: number`
  - `cancellationReason?: string`, `cancelledAt?: Date`, `cancelledByUserId?: ObjectId`
  - `idempotencyKey?: string`
- Indexes:
  - `{ institutionId: 1, educatorId: 1, fromDateKey: 1, toDateKey: 1, status: 1 }`
  - `{ institutionId: 1, departmentId: 1, status: 1, createdAt: -1 }`
  - `{ institutionId: 1, status: 1, currentApproverRole: 1, createdAt: -1 }`
  - `{ institutionId: 1, proposedSubstituteEducatorId: 1, peerAcceptanceStatus: 1 }`
  - `{ institutionId: 1, submittedByUserId: 1, idempotencyKey: 1 }` (`unique: true`, `partialFilterExpression: { idempotencyKey: { $type: 'string' } }`)

#### F. New Collection: `SubstitutionAssignment`
- Fields:
  - `institutionId`, `timetableId`, `leaveRequestId`, `leaveEducatorId`, `departmentId`
  - `dateKey: string`, `date: Date`
  - `day: number` (`1..7`), `period: number` (slot index of session start), `sessionDuration: number`
  - `sessionId: ObjectId`, `courseId: ObjectId`, `cohortId: ObjectId`, `venueId: ObjectId`, `sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL'`
  - `substituteEducatorId?: ObjectId` (nullable while `'UNASSIGNED'`)
  - `assignmentSource?: 'PEER_PROPOSED' | 'HOD_ASSIGNED' | 'AUTO_SUGGESTED'`
  - `status: 'UNASSIGNED' | 'PROPOSED' | 'ASSIGNED' | 'DECLINED' | 'CANCELLED' | 'COMPLETED'`
  - `assignedByUserId?: ObjectId`, `assignedAt?: Date`
  - `notes?: string`
  - `calendarDayExceptionId?: ObjectId` (cross-referenced if mirrored into `CalendarDayException`)
- **Critical Uniqueness / Double-Booking Prevention Indexes**:
  1. `{ institutionId: 1, leaveRequestId: 1, dateKey: 1, sessionId: 1 }` (`unique: true`) — one coverage record per impacted teaching session.
  2. `{ institutionId: 1, substituteEducatorId: 1, dateKey: 1, period: 1 }` (`unique: true`, `partialFilterExpression: { substituteEducatorId: { $exists: true }, status: { $in: ['PROPOSED', 'ASSIGNED', 'COMPLETED'] } }`) — database-level hard guard against concurrently assigning the same teacher to two rooms at the exact same date and period!
  3. `{ institutionId: 1, dateKey: 1, status: 1 }` (HOD daily coverage monitor).

#### G. New Collection: `Notification`
- Fields: `{ institutionId, recipientUserId, educatorId?, type: 'LEAVE_SUBMITTED' | 'LEAVE_APPROVED' | 'LEAVE_REJECTED' | 'LEAVE_CANCELLED' | 'PEER_SUB_REQUEST' | 'PEER_SUB_RESPONSE' | 'SUBSTITUTION_ASSIGNED' | 'SUBSTITUTION_CANCELLED' | 'SCHEDULE_DISRUPTION', title, body, deepLink, metadata: Mixed, isRead: boolean, readAt?, pushDeliveredAt?, pushError?, createdAt }`
- Indexes: `{ institutionId: 1, recipientUserId: 1, isRead: 1, createdAt: -1 }`, TTL index on `{ createdAt: 1 }` (`expireAfterSeconds: 180 * 86400`, 180 days retention).

---

### 1.4 Reversible Migration & Backward Compatibility Plan

1. **Zero Destructive Alters**: All additions to `Educator`, `Institution`, `RefreshToken`, `User`, and `AuditLog` are optional or defaulted. Existing onboarding steps 1–8, CSV imports, solver generation, exports, and admin workspaces operate identically if no leave policy or teacher account exists.
2. **Lazy Policy Seeding**: Rather than requiring a blocking DB migration script at startup, `LeavePolicyService.ensureDefaultPolicies(institutionId)` lazily creates the 6 baseline configurable policies (`CL`, `SL`, `DL`, `EL`, `RH`, `LWP`) the first time an admin opens Settings -> Leave Policies or a teacher opens Leave Balances—guarded by `{ institutionId, code }` unique index (`upsert` / catch `11000`).
3. **Explicit Up/Down Migration Script (`apps/server/src/scripts/migrations/2026_teacher_leave_v1.ts`)**:
   - `up`: Calls `syncIndexes()` on all new/updated models and backfills `icsFeedEnabled: false`, `leaveEligible: true` where unset.
   - `down` (reversible): Removes added optional fields (`$unset`) and safely drops only new collections (`LeavePolicyConfig`, `LeaveBalance`, `LeaveRequest`, `SubstitutionAssignment`, `DevicePushToken`, `Notification`) **only if** explicitly confirmed by CLI flag `--drop-new-collections`, leaving existing timetables/educators/users 100% untouched.

---

### 1.5 Mobile Auth, Storage & Security Trade-Offs

| Security Concern | Chosen Mechanism | Trade-Off & Rationale |
| :--- | :--- | :--- |
| **Token Delivery (`login`, `refresh`, `changePassword`)** | Keep `httpOnly; SameSite=Strict` cookies for web; **also** return `{ tokens: { accessToken, refreshToken, expiresInSeconds } }` when request carries header `X-Client-Platform: mobile` (and accept `refreshToken` in `req.body` on `/auth/refresh` & `/auth/logout` from mobile clients). | Web SPA remains 100% immune to JS token theft (XSS), while React Native stores `accessToken` + `refreshToken` cleanly in **hardware-backed `expo-secure-store`** (iOS Keychain / Android Keystore) without cookie-jar quirks across RN fetch bridges. |
| **Token Lifetime & Revocation** | Retain `15m` access JWT + `7d` rotating SHA-256 refresh token with reuse-detection tripwire + **per-device `DELETE /api/v1/auth/sessions/:deviceId`**. | Losing a phone compromises at most one device session and is revocable from any logged-in session or admin panel without signing out other devices unless reuse is detected. |
| **Offline Data Encryption** | Store tokens in `expo-secure-store` (encrypted at rest); store non-credential cached schedule/calendar in `expo-sqlite` scoped by `userId` and **wiped cleanly on logout / 401 reuse revocation**; optional user-toggled **Biometric Unlock** (`expo-local-authentication`). | Adding full-DB SQLCipher adds native build bloat and key-recovery lockouts on shared campus devices, whereas keeping credentials/sensitive medical docs out of SQLite (attachments stay server-side behind auth) balances fast offline boot (< 150ms) with strict PII hygiene. |
| **Forced Password Rotation (`mustChangePassword`)** | Existing `User.mustChangePassword: true` claim triggers mandatory first-screen **Set New Passphrase** flow inside the mobile app right after login (`403` guard on leave/self-service APIs until rotated, matching web behavior). | Prevents leaked onboarding CSV temporary passwords from leaving mobile sessions exposed. |
| **TLS & Certificate Pinning** | Mandatory HTTPS in production (ATS on iOS + `usesCleartextTraffic: false` on Android release; local dev override restricted strictly to `__DEV__`). Certificate pinning is **deferred/opt-in** behind build config. | Hardcoded leaf/intermediate pins break mobile apps overnight if an institutional college IT team or Let's Encrypt rotates certs without an app store update; OS CT logs + HTTPS TLS 1.3 is safer unless an institute specifically mandates pinning. |

---

## 2. 1.2 Policy Rules, Day Counting, State Machines & Worked Examples

### 2.1 State Machines

#### A. LeaveRequest Lifecycle & Multi-Tier Escalation

```
[Teacher / HOD submits request]
   |
   +--> Is proposedSubstituteEducatorId set AND peerAcceptanceRequired === true?
   |       |
   |       +--> YES --> ( PENDING_PEER ) --[Peer Declines]--> ( REJECTED / NEEDS_REASSIGN? )*
   |                       |                                    *(Returns to PENDING_HOD w/
   |                 [Peer Accepts]                              peerAcceptanceStatus='DECLINED'
   |                       |                                     so HOD can override/pick!)
   |                       v
   +--> NO ----------> ( PENDING_HOD ) <---+
                           |
           Wait: Who applied & how long?
           - Applicant is HOD (self) OR Applicant has no HOD -> skip PENDING_HOD -> ( PENDING_ADMIN )
           - Policy requires ADMIN or countedDays > multiTierThresholdDays:
               [HOD Approves] ----------> ( PENDING_ADMIN ) --[ADMIN Approves]--> ( APPROVED )
           - Standard within HOD limit:
               [HOD Approves] --------------------------------------------------> ( APPROVED )
           - Any approver rejects:
               [HOD or ADMIN Rejects] ------------------------------------------> ( REJECTED )

From PENDING_* before approval:
   [Teacher withdraws] --> ( WITHDRAWN )  [restores balance.pendingDays immediately]

From APPROVED:
   [Before endDateKey or Admin Retro-Cancel] --> ( CANCELLED )
       --> Restores balance.usedDays (or remaining unused days)
       --> Cancels all future UNASSIGNED/ASSIGNED SubstitutionAssignments
       --> Reverts synced CalendarDayExceptions & bumps cal:ver Redis key!
```

*Note on Peer Decline*: Rather than silently rejecting a teacher's urgent sick leave just because their suggested colleague was unavailable, a peer decline flips `peerAcceptanceStatus = 'DECLINED'` and advances the request directly into `PENDING_HOD` (notifying the teacher and HOD) so the HOD can assign a different substitute during approval.

#### B. SubstitutionAssignment Lifecycle

```
[LeaveRequest -> APPROVED]
        |
        +--> Creates 1 SubstitutionAssignment per impacted session in range
        |
        +--> Valid accepted peer substitute on request & free on that slot?
                |-- YES --> ( ASSIGNED ) [notifies peer + creates CalendarDayException]
                |-- NO  --> ( UNASSIGNED ) [highlights alert on HOD Approval/Subs Queue]
                                |
                    [HOD assigns candidate X]
                                |
                                v
                            ( ASSIGNED ) --[X goes on approved leave later]--> ( UNASSIGNED )*
                                                                                   *(cascade alert to HOD!)
```

---

### 2.2 Day-Counting & Sandwich Engine (Worked Examples)

Given `AcademicYear`, `CalendarEvent[]`, and `Institution.workingWeekConfig`:
1. Every date `d` in `[fromDateKey, toDateKey]` is first classified via `calendarProjectionService.evaluateDayStatus(d)`:
   - `REGULAR_TEACHING`: base weight `1.0`
   - `HALF_DAY` (e.g., odd working Saturday / half-day schedule): base weight `1.0` (if full-day leave applied on a scheduled college working day, standard HR counts 1 leave day; configurable `includeHalfWorkingDayAs: 'HALF' | 'FULL'`, default `'FULL'`).
   - `HOLIDAY` / `RESTRICTED_HOLIDAY` / `VACATION` / `WEEKLY_OFF`: base weight `0.0` (non-teaching).
   - `EXAM_DAY`: base weight `1.0` (teachers hold invigilation/exam duty unless vacation).

#### Worked Example 1 — `CL` (`sandwichMode: 'NONE'`) vs `EL` (`sandwichMode: 'ENCLOSED_AND_ADJACENT'`)
Suppose a college runs a **Monday–Friday + 1st/3rd/5th Saturday** schedule (2nd Saturday OFF, Sundays OFF), and **Friday `2026-11-13`** is Diwali (`HOLIDAY`).  
A teacher applies for leave from **Thursday `2026-11-12` to Monday `2026-11-16`** (5 calendar days, Sat `2026-11-14` is 2nd Saturday = `WEEKLY_OFF`, Sun `2026-11-15` = `WEEKLY_OFF`):

| Date | Day | Calendar Day Status | Mode A: `NONE` (UGC CL Default) | Mode B: `ENCLOSED_ONLY` (Sandwiched inside same request) |
| :--- | :--- | :--- | :--- | :--- |
| `2026-11-12` | Thu | `REGULAR_TEACHING` | **1.0** (`WORKING_DAY`) | **1.0** (`WORKING_DAY`) |
| `2026-11-13` | Fri | `HOLIDAY` (Diwali) | **0.0** (`HOLIDAY_EXCLUDED`) | **1.0** (`SANDWICH_HOLIDAY`) |
| `2026-11-14` | Sat (2nd) | `WEEKLY_OFF` | **0.0** (`WEEKLY_OFF_EXCLUDED`) | **1.0** (`SANDWICH_WEEKLY_OFF`) |
| `2026-11-15` | Sun | `WEEKLY_OFF` | **0.0** (`WEEKLY_OFF_EXCLUDED`) | **1.0** (`SANDWICH_WEEKLY_OFF`) |
| `2026-11-16` | Mon | `REGULAR_TEACHING` | **1.0** (`WORKING_DAY`) | **1.0** (`WORKING_DAY`) |
| **Total Deducted** | | | **`2.0 days`** | **`5.0 days`** |

**Adjacent Bridge Case (`ENCLOSED_AND_ADJACENT`)**:  
Suppose the teacher instead submits Request #1 for **Thursday `2026-11-12` only** (1.0 day) and later submits Request #2 for **Monday `2026-11-16` only**. Under `ENCLOSED_AND_ADJACENT`, when validating Request #2, the engine checks backwards across consecutive non-working days (`Sun`, `2nd Sat`, `Fri Holiday`) and finds Request #1 (`PENDING`/`APPROVED`) directly on `2026-11-12` — flagging Fri/Sat/Sun (+3.0 days) cleanly in the `dayBreakdown` preview **before submission** so there is zero surprise deduction!

---

### 2.3 Half-Day Split & Period-Wise Session Mapping

How does ChronosAI determine morning vs afternoon classes for `HALF_DAY` leave?
1. **Determine `splitSlot` from `Institution.timeConfig` (Single Source of Truth)**:
   - Explicit `Institution.leaveSettings.halfDaySplitSlot` if configured, **else**
   - Look for a break in `timeConfig.breaks` whose `label` matches `/lunch/i` OR with the longest `minutes` (`afterSlot` becomes `splitSlot`), **else**
   - `Math.ceil(timeConfig.slotsPerDay / 2)` (e.g., on an 8-period day with breaks `[2, 4]`, lunch break `afterSlot: 4` -> periods `0,1,2,3` are `FIRST_HALF`, periods `4,5,6,7` are `SECOND_HALF`).
2. **Half-Day Rule Restrictions**:
   - Allowed only when `fromDateKey === toDateKey` (single calendar day) and policy has `allowHalfDay: true`.
   - Counted weight = `0.5` on a `REGULAR_TEACHING` day; rejected on `HOLIDAY`/`WEEKLY_OFF` (`422 Cannot apply half-day leave on a non-working day`).
   - Only `TimetableSlot`s overlapping `periods < splitSlot` (`FIRST_HALF`) or `periods >= splitSlot` (`SECOND_HALF`) trigger `SubstitutionAssignment`s. A 2-hour contiguous practical spanning across the split is flagged completely to avoid splitting a lab mid-experiment.
3. **Period-Wise Short Leave (`PERIOD_WISE`)**:
   - Single day only (`fromDateKey === toDateKey`), enabled per policy (e.g. `OD`).
   - Teacher selects 1+ slots on that day (e.g., periods `5, 6`).
   - Counted deduction = `roundHalfUp((selectedPeriodCount / timeConfig.slotsPerDay), 2)` or configurable fixed step (e.g., `0.25` / `0.5` ceiling threshold), shown transparently on `POST /leave/me/requests/preview`.

---

### 2.4 Leave Balance Ledger & Recalculation Rules

Invariant: **`availableDays = openingDays + accruedDays + adjustmentDays - pendingDays - usedDays`**.

| Event | Ledger Mutation (Atomic `$inc` with `version` guard) | Balance Check |
| :--- | :--- | :--- |
| **Teacher Submits Request (`countedDays = D`)** | `pendingDays += D` | Require `availableDays >= D` (unless `policy.isUncapped` e.g. LWP). Rejection returns `422 Insufficient Leave Balance`. |
| **HOD/Admin Rejects or Teacher Withdraws** | `pendingDays -= D` (floor 0 assertion) | Instant restoration. |
| **Final Approver Approves** | `pendingDays -= D`, `usedDays += D` | Atomic transaction / single-doc update. |
| **Teacher Cancels Approved Leave (Full Future)** | `usedDays -= D` | All upcoming `SubstitutionAssignment`s become `CANCELLED`; `CalendarDayException` removed; `cal:ver` bumped. |
| **Partial Mid-Leave Cancellation / Early Return** | Recalculate `dayBreakdown` only through `(returnDateKey - 1)`; refund `D_unused = D - D_consumed`; `usedDays -= D_unused` | Cancels only future date substitutions `>= returnDateKey`. |
| **Unexpected Holiday Declared Inside Already-Approved Leave (e.g., Rain/Bandh Closure)** | Calendar Admin triggers optional "Reconcile Leave for New Holiday": if `sandwichMode === 'NONE'`, `usedDays` automatically refunds affected day weights and marks that day `HOLIDAY_EXCLUDED`. | Preserves fairness so faculty aren't docked leave when campus closed anyway. |

---

### 2.5 Overlap, Concurrency & HOD Self-Approval Guards

1. **Overlap Detection**: Before creating a `LeaveRequest`, server queries existing `LeaveRequest`s for `(institutionId, educatorId)` with `status IN ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED']` overlapping `[fromDateKey, toDateKey]`.
   - Two `FULL_DAY` requests overlapping any date -> **`409 Conflict`**.
   - Two single-day `HALF_DAY` requests on the same date: rejected (`409`) if same half (`FIRST_HALF` + `FIRST_HALF`), **allowed** if complementary (`FIRST_HALF` + `SECOND_HALF`, e.g., morning CL + afternoon OD!).
   - `PERIOD_WISE` requests reject if selected period sets intersect on that date (`409`).
2. **Double-Submit Idempotency**: Offline mobile queue retries pass `Idempotency-Key` header/body; unique partial index `{ institutionId, submittedByUserId, idempotencyKey }` returns the existing created `LeaveRequest` (`200`/`201`) cleanly on retry without double-deducting balance!
3. **Self-Approval Hard Guard**: Inside `decideLeaveRequest`, compare `leaveRequest.educatorId` with `req.user.educatorId` AND `leaveRequest.submittedByUserId` with `req.user.userId`: if either matches, **unconditionally reject `403 Forbidden (SELF_APPROVAL_FORBIDDEN)`** unless an `ADMIN` institution explicitly configures multi-admin peer escalation, and **HODs are strictly blocked from approving their own requests** (`PENDING_ADMIN` routing is automatic on submission).

---

### 2.6 Substitution Ranking & Fairness Algorithm

When an HOD views candidates for an impacted session `(dateKey, day, period, sessionDuration, courseId, cohortId, departmentId, leaveEducatorId)`:

**Step 1 — Hard Eligibility Filter (All educators in institution except `leaveEducatorId`)**:
Exclude educator `E` if ANY of the following hold on `dateKey` across `[period .. period + sessionDuration - 1]`:
1. `E` has an active regular/published `TimetableSlot` (excluding sessions cancelled by `E`'s own exception).
2. `E` has an `ExamTimetable` invigilation assignment overlapping any minute of that slot window.
3. `E` has an `APPROVED` `LeaveRequest` covering that date/half/slot (`PENDING_*` is surfaced as a soft warning badge *"Leave pending"* so HOD doesn't assign blindly).
4. `E` already has an active `SubstitutionAssignment` (`ASSIGNED`/`PROPOSED`/`COMPLETED`) on `(dateKey, period..period+duration-1)`.
5. `E.maxHoursPerDay` or `E.maxHoursPerWeek` would be **strictly exceeded** if `E` covers this session (flagged unless HOD picks "Force Override" on emergency).

**Step 2 — Composite Fairness Score (Higher = Better Candidate)**:
$$\text{Score}(E) = W_{\text{dept}} \cdot I_{\text{sameDept}} + W_{\text{course}} \cdot I_{\text{qualifiedCourse}} + W_{\text{cohort}} \cdot I_{\text{teachesCohort}} + W_{\text{load}} \cdot (\text{dailyHeadroom}) - W_{\text{equity}} \cdot \text{subsThisTerm}(E) - W_{\text{consec}} \cdot I_{\text{creates3PlusConsecutive}} - W_{\text{pref}} \cdot I_{\text{unavailableSlot}}$$

Default institution-editable weights:
- `sameDepartment = +30`, `qualifiedCourse = +40` (checks `E.qualifiedCourseIds` or active `CourseOffering`), `cohortFamiliarity = +20`, `dailyHeadroom = +5 per free period left today`, `equityPenaltyPerSub = -12` (strongly spreads substitution load across faculty rather than overloading one cooperative junior teacher!), `consecutive3PlusPenalty = -15`, `unavailableSlotPenalty = -20`.
- Candidates are returned sorted descending with transparent explanation chips (`["Same Dept", "Teaches CSE-3A", "1 sub this term", "2/4 hrs today"]`) + conflict/warning metadata (`hasPendingLeave`, `hasAccount: boolean`).

---

## 3. 1.3 API Specifications (`/api/v1`)

All endpoints enforce `authenticate(config)`, `tenantScopingPlugin`, RFC 7807 `application/problem+json` errors, and Zod validation from `@chronosai/shared-types`. Base prefix `/api/v1` (with `/api` unversioned alias per `app.ts` convention).

### 3.1 Auth, Multi-Device Sessions, Push & Account Deletion

| Method & Path | Roles | Request / Headers | Response Summary & Key Rules |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/auth/institution-preview` *(new)* | Public (Rate-Limited) | `?code=SISTEC` | Returns minimal public login branding `{ code, name, logoUrl }` so mobile login screen displays college branding upon selecting institute code (`404` if unknown). |
| `POST /api/v1/auth/login` *(extended)* | Public | `{ email, password, institutionCode?, deviceId?, deviceName?, platform?, appVersion? }`; Header `X-Client-Platform?: 'mobile' \| 'web'` | Verifies `institutionCode` matches `user.institutionId` when provided (generic `401` on mismatch); keeps cookies for web; when `X-Client-Platform === 'mobile'`, includes `tokens: { accessToken, refreshToken, expiresInSeconds: 900 }`. Stores device metadata on `RefreshToken`. |
| `POST /api/v1/auth/refresh` *(extended)* | Public (Refresh) | Mobile: `{ refreshToken, deviceId? }` + `X-Client-Platform: mobile`; Web: cookie | Rotates SHA-256 `RefreshToken`, preserves reuse-detection tripwire, updates `lastUsedAt`, returns fresh JSON `tokens` for mobile. |
| `POST /api/v1/auth/logout` *(extended)* | Auth / Token | Mobile: `{ refreshToken?, deviceId? }` | Revokes matching `RefreshToken` AND disables push for `deviceId` in `DevicePushToken`. |
| `GET /api/v1/auth/sessions` | Any Authenticated | — | Lists active non-revoked sessions `{ deviceId, deviceName, platform, appVersion, lastUsedAt, createdAt, isCurrent }`. |
| `DELETE /api/v1/auth/sessions/:deviceId` | Any Authenticated | — | Revokes all `RefreshToken`s for that `deviceId` + disables its `DevicePushToken` + records `DEVICE_REVOKED`. |
| `POST /api/v1/auth/devices/push-token` | Any Authenticated | `{ deviceId, deviceName, platform: 'android' \| 'ios', provider: 'FCM', pushToken, appVersion }` | Upserts `DevicePushToken` scoped by `(institutionId, userId, deviceId)`. |
| `POST /api/v1/auth/account/deletion-request` | Any Authenticated (Store Mandate) | `{ password, reason? }` | Required for **Apple 5.1.1(v) & Google Play**: immediately revokes all user sessions & push tokens, disables login (`status: 'DISABLED'`, anonymized `email`/`passwordHash`), preserves linked `Educator` historical timetables, logs `ACCOUNT_DELETION_REQUESTED`, notifies `ADMIN`. Also backed by public static info page `GET /account-deletion` URL for Google Play Store listing. |

### 3.2 Enhanced Teacher Self-Service & ICS Calendar Feed

*(Update `teacherRoutes.ts` `/me/*` guard from `requireRole('TEACHER')` to `requireRole('TEACHER', 'HOD', 'ADMIN', 'COORDINATOR')` whenever the user has `req.user.educatorId` — so HODs who also teach see their own mobile/web teacher schedule!)*

| Method & Path | Roles | Query / Params | Response & Additions |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/teacher/me/bootstrap` *(new)* | Teaching Account (`educatorId` required) | `?from=...&to=...` | Single-shot mobile cold-start/sync payload: `{ institution: { id, name, code, logoUrl, timezone, timeConfig, workingWeekConfig, leaveSettings }, educator, calendarVersion, todayDigest: { dateKey, dayStatus, label, nowSession?, nextSession?, onApprovedLeaveToday, myLeaveStatus? }, unreadNotificationCount, leaveSummaryBalances[] }`. Supports **`If-None-Match: W/"cal-{institutionId}-v{ver}"`** returning `304 Not Modified` when unchanged! |
| `GET /api/v1/teacher/me/timetable` *(enhanced)* | Teaching Account | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | Adds `institutionLogoUrl`, `calendarVersion`, and per-session overlay fields: `coverageStatus: 'NORMAL' \| 'ON_LEAVE_UNCOVERED' \| 'COVERED_BY_SUBSTITUTE' \| 'SUBSTITUTING' \| 'CANCELLED'`, `substituteEducatorName?`, `coveringForEducatorName?`, `leaveRequestId?`, `substitutionAssignmentId?`. |
| `GET /api/v1/teacher/me/calendar` *(enhanced)* | Teaching Account | `?from=...&to=...&academicYearId=...&termId=...` | Adds per-date markers on `days[]`: `myLeaveStatus?: 'PENDING' \| 'APPROVED'`, `myLeaveCode?`, `substitutingCount: number`, `invigilationCount: number`. |
| `GET /api/v1/teacher/me/teaching-summary` *(enhanced)* | Teaching Account | `?from=...&to=...&academicYearId=...&termId=...` | Adds `effectiveTeachingHours`, `leaveHoursDeducted`, `substitutionHoursAdded`, `substitutionsServedCount`, and `leaveBalances[]`. |
| `GET /api/v1/teacher/me/ics-config` | Teaching Account | — | Returns `{ enabled, maskedFeedUrl, feedUrl? }` (raw token shown only upon explicit rotate/enable). |
| `POST /api/v1/teacher/me/ics-token/rotate` | Teaching Account | `{ enabled: boolean }` | Generates 32-byte URL-safe token, saves `SHA-256` hash on `Educator.icsFeedTokenHash`, returns one-time `webcal://` / `https://.../api/v1/calendar/feed/teacher/:token.ics` subscription URL. |
| `GET /api/v1/calendar/feed/teacher/:token.ics` | Public (Tokenized, Rate-Limited) | `:token.ics` (token redacted in all HTTP/error logs) | `Content-Type: text/calendar; charset=utf-8`, `Cache-Control: private, max-age=900`; emits RFC 5545 `VCALENDAR` spanning `-14d` to `+90d` with class times, rooms, holidays, and **cancelled/covered status only—strictly zero leave types or reasons**. `404` if revoked/disabled. |

### 3.3 Leave Policies, Balances, Preview, Applications & Attachments

| Method & Path | Roles | Payload / Params | Behavior & Errors |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/leave/policies` | All Authenticated | `?includeInactive=false` | Ensures lazy defaults if none exist; returns ordered `LeavePolicyConfig[]` + `institution.leaveSettings`. |
| `PUT /api/v1/leave/policies` | `ADMIN` (or `COORDINATOR` if delegated) | `{ leaveSettings?, policies: LeavePolicyConfig[] }` | Full validation (unique codes, valid `sandwichMode`, notice >= 0, `approvalChain` non-empty). Updates `Institution.leaveSettings` and upserts policies; audits `LEAVE_POLICY_SAVED`. |
| `GET /api/v1/leave/me/balances` | Teaching Account | `?academicYearId=...` | Lazily initializes missing `LeaveBalance` ledgers for active academic year + eligible policies; returns exact `opening`, `accrued`, `adjustment`, `pending`, `used`, `available`. |
| `PATCH /api/v1/leave/balances/:educatorId` | `ADMIN` | `{ academicYearId, leaveCode, adjustmentDelta, reason }` | Admin manual adjustment (e.g., granting Comp-Off or carry-forward correction) with atomic `$inc` + audit log. |
| `POST /api/v1/leave/me/requests/preview` | Teaching Account | `{ leaveCode, fromDateKey, toDateKey, durationMode, halfDaySession?, periodSelections? }` | **Zero-side-effect dry run**: runs `LeaveRulesEngine` against calendar & timetable -> returns `{ valid, validationErrors[], countedDays, availableBefore, availableAfter, dayBreakdown[], impactedSessions[], approvalChainPreview[], requiresDocument }` so teacher sees exact sandwich days & classes before clicking Submit! |
| `GET /api/v1/leave/me/requests` | Teaching Account | `?academicYearId=...&status=...` | Lists teacher's own leave requests + embedded `substitutions[]` status (whether each class is covered yet). |
| `POST /api/v1/leave/me/requests` | Teaching Account | Same as preview + `{ reason, contactDuringLeave?, attachmentIds[], proposedSubstituteEducatorId?, idempotencyKey? }` | Validates policy + overlap (`409`) + balance (`422`) + doc requirement -> reserves `pendingDays` atomically -> sets `status` (`PENDING_PEER` / `PENDING_HOD` / `PENDING_ADMIN`) -> creates `Notification` + queues push -> returns `201`. |
| `POST /api/v1/leave/me/requests/:id/cancel` | Teaching Account (`owner`) or `ADMIN` | `{ reason?, returnDateKey? }` | Withdraws pending OR cancels approved leave (full or partial early-return) -> restores balance -> cancels future `SubstitutionAssignment`s -> reverts `CalendarDayException`s -> bumps `cal:ver`. |
| `POST /api/v1/leave/attachments` | Teaching Account | `multipart/form-data` (`file`, max `5 MB`, allowed PDF/PNG/JPEG/WEBP) | Verifies MIME **magic bytes** (not extension alone), stores under UUID key in scoped storage (`LEAVE_STORAGE_DIR`), returns `{ attachmentId, fileName, mimeType, sizeBytes }`. |
| `GET /api/v1/leave/attachments/:attachmentId` | Request Owner, Assigned Approver (`HOD` in dept / `ADMIN`) | — | Streams attachment only after tenant + relationship authorization check (`403` otherwise); `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`. |

### 3.4 HOD/Admin Approvals, Peer Requests, Substitutions & Notifications

| Method & Path | Roles | Payload / Params | Behavior & Rules |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/leave/peer-requests` | Teaching Account | — | Pending peer-substitution requests naming `req.user.educatorId`. **Redacted payload: exposes ONLY dates, periods, courses, rooms & applicant name—NEVER `leaveCode`, category, or `reason`.** |
| `POST /api/v1/leave/peer-requests/:id/respond` | Teaching Account (named peer only) | `{ decision: 'ACCEPT' \| 'DECLINE', note? }` | `403` if caller != `proposedSubstituteEducatorId`. Non-blocking: updates `peerAcceptanceStatus` (without stalling `PENDING_HOD`/`PENDING_ADMIN`); a `DECLINE` clears peer suggestion and triggers instant substitute candidate re-ranking for HOD. |
| `GET /api/v1/leave/approvals` | `HOD`, `ADMIN` | `?status=PENDING&departmentId=...&from=...&to=...` | `HOD` sees only `req.user.departmentId` requests (excluding own self-requests unless read-only); `ADMIN` sees escalated `PENDING_ADMIN` and cross-dept view. Each item includes `impactedSessions[]` + `balanceSnapshot`. |
| `POST /api/v1/leave/approvals/:id/decide` | `HOD`, `ADMIN` | `{ decision: 'APPROVE' \| 'REJECT', remarks?, inlineSubstitutions?: Array<{ dateKey, sessionId, substituteEducatorId }> }` | **Enforces self-approval guard (`403`)** & dept scope. On final `APPROVE`: moves `pendingDays -> usedDays`, creates `SubstitutionAssignment`s, applies any `inlineSubstitutions`, syncs `CalendarDayException`s, bumps `cal:ver`, notifies teacher + substitutes. |
| `GET /api/v1/substitutions/candidates` | `HOD`, `ADMIN` | `?leaveRequestId=...&dateKey=...&sessionId=...` (or `?assignmentId=...`) | Executes `SubstitutionRanker` -> returns ranked institution faculty (including unlinked teachers!) with scores, reason chips, load telemetry, and conflict exclusions. |
| `POST /api/v1/substitutions/assign` | `HOD`, `ADMIN` | `{ assignmentId, substituteEducatorId, overrideSoftConstraint?: boolean, notes? }` | Re-verifies zero hard clash at `(dateKey, period..period+duration-1)` -> atomically updates `SubstitutionAssignment` (caught by unique partial index -> `409` on race) -> syncs `CalendarDayException` (`SUBSTITUTED`) -> bumps `cal:ver` -> notifies substitute (if account exists) & dept timetable coordinator. |
| `DELETE /api/v1/substitutions/:assignmentId` | `HOD`, `ADMIN` | — | Unassigns substitute (`status -> UNASSIGNED`), removes `CalendarDayException`, notifies previous substitute, bumps `cal:ver`. |
| `GET /api/v1/teacher/me/substitutions` | Teaching Account | `?from=...&to=...` | Lists upcoming/past extra duties assigned to `req.user.educatorId`. |
| `GET /api/v1/notifications/me` | Any Authenticated | `?cursor=...&unreadOnly=false` | Paginated in-app notifications + `unreadCount`. |
| `PATCH /api/v1/notifications/me/read` | Any Authenticated | `{ ids?: string[], markAll?: boolean }` | Marks notifications read atomically. |

---

## 4. 1.4 UX Flows & Screen Wireframes

### 4.1 Design System Alignment

Both mobile (`apps/mobile`) and web (`apps/client`) adhere strictly to `DESIGN.md` and `apps/client/src/index.css`:
- **Surfaces**:
  - Light: Canvas `#FAFAFA`, Card `#FFFFFF`, Elevated `#F4F4F5`, Border `#E4E4E7`, Primary Text `#18181B`, Muted `#71717A`.
  - Dark: Canvas `#121215`, Card `#16161A`, Elevated `#1E1E24`, Border `#27272A`, Primary Text `#FAFAFA`, Muted `#D4D4D8` / `#A1A1AA`.
- **Accents & Status**: Technical Cobalt `#2563EB` / `#3B82F6` (primary CTA/active state), Emerald `#10B981` (clear / approved / live class), Amber `#D97706` / `#FBBF24` (substitute duty / pending approval / lab), Red `#DC2626` / `#F87171` (rejected / uncovered clash / holiday off).
- **Typography**: `Plus Jakarta Sans` UI copy + **`JetBrains Mono`** tabular numerals for all slot times (`09:00–10:00`), room numbers (`LH-204`), course codes (`CS301`), and balance counts (`6.5 / 8.0`).
- **Accessibility & Ergonomics**: Every interactive button/row >= **44×44px** tap height, WCAG AA >= **4.5:1** contrast on all states, zero duplicate widgets displaying identical data, and explicit offline/sync state chips.

---

### 4.2 Mobile App Screens (Phase 3)

#### Screen M1: Sign-In & First-Time Passphrase Rotation (`mustChangePassword`)
*(If admin skipped teacher accounts, mobile isn't used — admin web keeps working cleanly.)*

```
+---------------------------------------+     +---------------------------------------+
|  [ChronosAI Mark]  ChronosAI Faculty  |     |  [!] Security Check Required          |
|---------------------------------------|     |                                       |
|  Institutional Single Sign-On         |     |  Welcome, Prof. Ananya Sharma         |
|  Connect with credentials provided    |     |  Your admin issued a temporary        |
|  by your College / HOD.               |     |  password. Set a new passphrase       |
|                                       |     |  to unlock your schedule.             |
|  Institutional Email                  |     |                                       |
|  [ ananya.sharma@sistec.ac.in       ] |     |  Current Temporary Password           |
|                                       |     |  [ ••••••••••••                 (Eye) ] |
|  Password                             |     |                                       |
|  [ ••••••••••••••••             (Eye) ] |     |  New Passphrase (>= 10 chars)         |
|                                       |     |  [ ••••••••••••••••••••         (Eye) ] |
|  [           Sign In  ->            ] |     |  Strength: [■■■■□] STRONG             |
|                                       |     |  [✓] 10+ chars  [✓] Mixed case/symbol |
|  Forgot password? Contact College IT  |     |  [✓] Excludes name/email/institute    |
|  or [ Reset via Web Portal -> ]       |     |                                       |
|                                       |     |  Confirm New Passphrase               |
|                                       |     |  [ ••••••••••••••••••••               ] |
|                                       |     |                                       |
|  Theme: (Light) (Dark) (System)       |     |  [    Update Passphrase & Enter ->  ] |
+---------------------------------------+     +---------------------------------------+
```

#### Screen M2: `Today` Tab (First-5-Seconds Mission Control Anchor)
Displays institution logo from Settings, current/next class countdown, disruption/leave banner, and concise today timeline:

```
+---------------------------------------+
| [Logo] SISTEC Bhopal   [Synced 2m •]  |
| Thu, 12 Nov 2026  •  Prof. A. Sharma  |
+---------------------------------------+
| +-----------------------------------+ |
| | ● NEXT IN 14 MIN       09:00-10:00| |
| | CS301 · Operating Systems         | |
| | Room: LH-204   Cohort: CSE-3A     | |
| | [Normal Regular Session]          | |
| +-----------------------------------+ |
|                                       |
| [ ! 1 Substitute Duty Added Today ]   |
|---------------------------------------|
| TODAY'S TIMELINE (5 Sessions)         |
|                                       |
| 09:00-10:00  [P1]  CS301 · LH-204     |
|  NEXT IN 14M  CSE-3A · Lecture        |
|---------------------------------------|
| 10:00-11:00  [P2]  FREE / PREP SLOT   |
|---------------------------------------|
| 11:00-11:15  --- MORNING BREAK ---    |
|---------------------------------------|
| 11:15-12:15  [P3]  SUB: PHY102        |
|  [AMBER] Covering Dr. Verma · LH-105  |
|---------------------------------------|
| 13:15-15:15  [P5-6] CS301L · Lab-2    |
|  2h Contiguous Practical · Batch B1   |
|---------------------------------------|
| Quick Action: [+ Apply for Leave]     |
+---------------------------------------+
| [Today] [Timetable] [Cal] [Leave] [Me]|
+---------------------------------------+
```
*Holiday / On-Leave Variant*: The top hero card swaps cleanly to Emerald/Amber full-width status (*"Diwali Holiday — No Classes Today · Next teaching day: Mon 16 Nov"*) OR (*"On Approved Casual Leave · All 3 classes covered"*).

#### Screen M3: `Timetable` Tab (Week/Day Grid + Break Indicators)

```
+---------------------------------------+
| Weekly Timetable      [Day] [Week •]  |
| <   Week: 09 Nov - 14 Nov 2026    >   |
+---------------------------------------+
| [M 09] [T 10] [W 11] [T 12*] [F 13!]  |
|                       Thu     Diwali  |
|---------------------------------------|
| P1 09:00 | CS301   | CSE-3A  | LH-204 |
| P2 10:00 | -- Free --                 |
|    11:00 | ··· Morning Break (15m) ·· |
| P3 11:15 | PHY102* | ME-1B   | LH-105 |  <-- *Amber badge: Substituting
| P4 12:15 | CS402#  | CSE-4B  | LH-201 |  <-- #Muted strikethrough if on leave
|    13:15 | ··· Lunch Break (45m) ···· |
| P5 14:00 | CS301L  | B1 Lab  | LAB-02 |
| P6 15:00 | (cont.) | B1 Lab  | LAB-02 |
+---------------------------------------+
| Legend: [■] Regular  [■] Sub Added    |
| [■] Covered on Leave [■] Exam Duty    |
|                     [Export Week PDF] |
+---------------------------------------+
| [Today] [Timetable] [Cal] [Leave] [Me]|
+---------------------------------------+
```

#### Screen M4: `Calendar` Tab (Academic Year Heatmap + Teaching Load + ICS Sync)

```
+---------------------------------------+
| Year Calendar 2026-27 (ODD Term)      |
| [ Subscribe Calendar (.ics) -> ]      |
+---------------------------------------+
| <         November 2026          >    |
|  M   T   W   T   F   S   S            |
|                      1w               |
|  2   3   4   5   6   7h  8w           |
|  9  10  11  12• 13* 14w 15w           |
| 16  17  18e 19e 20e 21  22w           |
| 23  24  25  26  27  28w 29w           |
| 30                                    |
| Dots: *Holiday  wOff  eExam  •Leave   |
|       hHalf-day                       |
+---------------------------------------+
| SELECTED: Fri 13 Nov 2026             |
| [HOLIDAY] Diwali Festival             |
| Regular classes suspended all day.    |
|---------------------------------------|
| TERM SNAPSHOT (ODD 2026)              |
| Working Days: 74 / 90 min             |
| Weekly Base Hrs: 16h | Sub Served: +2h|
| Invigilation Duties: 3 upcoming ->    |
+---------------------------------------+
| [Today] [Timetable] [Cal] [Leave] [Me]|
+---------------------------------------+
```

#### Screen M5: `Leave` Tab & Interactive Apply Wizard (With Live Day-Breakdown Preview)

```
+---------------------------------------+     +---------------------------------------+
| Leave & Coverage     [+ Apply Leave]  |     | <-  Apply for Leave                   |
+---------------------------------------+     +---------------------------------------+
| BALANCES (2026-27)                    |     | 1. Leave Type: [ Casual Leave (CL) v] |
| [CL 6.5/8] [SL 10/10] [OD 28/30] ...  |     |    Available: 6.5 days (No Sandwich)  |
|---------------------------------------|     |                                       |
| PEER COVERAGE REQUESTS (1 Action!)    |     | 2. Duration: (Full) (Half) (Periods)  |
| Dr. Verma asks you to cover Thu P3?   |     |    From: [ 2026-11-12 ] To: [2026-11-16]|
| [Decline]              [Accept Cover] |     |---------------------------------------|
|---------------------------------------|     | LIVE CALCULATION PREVIEW              |
| MY REQUESTS                           |     | Counted Deduction:  2.0 days          |
| ● CL · 12-16 Nov (2.0d)   [APPROVED]  |     |  • Thu 12 Nov: 1.0d (Working)         |
|   3/3 sessions covered by peers       |     |  • Fri 13 Nov: 0.0d (Holiday Excl.)   |
|   [Cancel Future Leave]               |     |  • Sat/Sun:    0.0d (Weekly Off)      |
|---------------------------------------|     |  • Mon 16 Nov: 1.0d (Working)         |
| ○ OD · 24 Nov (0.5d PM) [PENDING HOD] |     |                                       |
|   2 sessions impacted                 |     | Impacted Classes (3):                 |
|   [Withdraw Request]                  |     |  • 12 Nov P1 CS301 · P5-P6 CS301L     |
+---------------------------------------+     |  • 16 Nov P2 CS301                    |
                                              |---------------------------------------|
                                              | 3. Reason (Required):                 |
                                              | [ Attending family function...      ] |
                                              |                                       |
                                              | 4. Suggest Peer Substitute (Optional):|
                                              | [ Search dept colleague...        v ] |
                                              | 5. Attachment (Optional PDF/JPG):     |
                                              | [ + Attach Supporting File (<=5MB)  ] |
                                              |                                       |
                                              | [      Submit Leave Request  ->     ] |
+---------------------------------------+     +---------------------------------------+
```

#### Screen M6: `Alerts & Profile` Tab (Inbox + Device Security + Account Deletion Mandate)

```
+---------------------------------------+
| Notifications & Account               |
+---------------------------------------+
| UNREAD ALERTS (2)        [Mark Read]  |
| • [10m] Substitution Assigned         |
|   Covering PHY102 (ME-1B) Thu 11:15   |
| • [2h] CL Request Approved by HOD     |
|   12-16 Nov (2.0 days deducted)       |
|---------------------------------------|
| PREFERENCES & SECURITY                |
| Push Alerts:            [ ON ]        |
| Biometric App Lock:     [ ON ]        |
| Theme:     [Light] [Dark*] [System]   |
| Change Password          [ Update -> ]|
| Active Devices (2)       [ Manage -> ]|
|---------------------------------------|
| CALENDAR SYNC & DATA                  |
| .ics Subscription Feed   [ Active -> ]|
|---------------------------------------|
| [ Sign Out This Device ]              |
| [ Request Account Deletion -> ]       | <-- Apple 5.1.1(v) + Google Play compliant
+---------------------------------------+
```

---

### 4.3 Web Admin / HOD & Teacher Portal Screens (Phase 4)

Integrated cleanly into ChronosAI's existing `Navbar.tsx` (`Workspace | Calendar | Leaves & Subs | Import | Settings`) without duplicating telemetry shown on `WorkspacePage`:

#### Screen W1: HOD / Admin Leave Approvals & Substitution Workbench (`/app/leaves`)

```
+---------------------------------------------------------------------------------------------------+
| Navbar: [Logo] ChronosAI  | Workspace | Calendar | [Leaves & Subs*] | Import | Settings | Theme |
+---------------------------------------------------------------------------------------------------+
| Department: Computer Science (CSE)      Filters: [Pending (4)] [Uncovered Classes (3)] [History]  |
+-----------------------------------------+---------------------------------------------------------+
| APPROVAL QUEUE (Left Rail)              | REQUEST DETAIL & COVERAGE ASSIGNMENT (Main Pane)        |
|-----------------------------------------|---------------------------------------------------------+
| [SELECTED]                              | Prof. Ananya Sharma (EMP-104 · CSE)                     |
| Prof. Ananya Sharma · CL · 2.0 days     | Type: Casual Leave (CL)  | Balance: 6.5 -> 4.5 days     |
| 12 Nov - 16 Nov 2026                    | Dates: 12 Nov - 16 Nov (Excluded: Fri Diwali, Sat/Sun)  |
| [!] 3 Classes Impacted · 0 Covered      | Reason: "Attending out-of-station family ceremony"      |
| Peer Suggested: Dr. R. Verma (Accepted) | Escalation: Within HOD authority (<= 5 days)            |
|-----------------------------------------|---------------------------------------------------------+
| Prof. K. Mehta · OD · 1.0 day           | IMPACTED TIMETABLE SESSIONS (Assign Substitutes Inline) |
| 19 Nov 2026  | Attachment: invite.pdf   | +-----------------------------------------------------+ |
| 2 Classes Impacted · 2/2 Covered        | | Date       | Time        | Course | Cohort| Assign Sub| |
|-----------------------------------------| |------------|-------------|--------|-------|-----------| |
| [ESCALATED TO ADMIN]                    | | Thu 12 Nov | 09:00-10:00 | CS301  | CSE-3A|[Dr.Verma v]| |
| Dr. S. Patel (HOD) · EL · 6.0 days      | |            |             |        |       | Rank #1   | |
| Note: HOD cannot self-approve -> ADMIN  | | Thu 12 Nov | 14:00-16:00 | CS301L | Lab-2 |[Pick Sub v]| |
|                                         | | Mon 16 Nov | 10:00-11:00 | CS301  | CSE-3A|[Dr.Verma v]| |
|                                         | +-----------------------------------------------------+ |
|                                         | CANDIDATE PICKER FOR: Thu 12 Nov 14:00-16:00 (CS301L)    |
|                                         | • Dr. N. Rao (Score 94) [Same Dept][Qualified][1 Sub]   |
|                                         | • Prof. M. Iyer (Score 71) [Same Dept][Free 2h][0 Subs] |
|                                         | x Prof. S. Khan [EXCLUDED: Teaches CS402 P5 @ LH-201]   |
|                                         |---------------------------------------------------------|
|                                         | Remarks: [ Approved. Lab covered by Dr. Rao.          ] |
|                                         | [ Reject Request ]        [ Approve & Save Coverage -> ]|
+-----------------------------------------+---------------------------------------------------------+
```
- **Mobile 390px / 768px Responsive Layout**: On screens `< 1024px`, the left queue renders as a concise list that pushes into the Request Detail view (with a sticky `<- Back to Queue` bar) and candidate picking opens inside `ResponsiveDialog` (bottom sheet), guaranteeing **0px horizontal overflow**.

#### Screen W2: Admin Settings — Leave Policies & Substitution Rules (`/app/settings?tab=leaves`)

Fits cleanly as a dedicated Settings tab alongside Time Structure, Breaks, Logo, and User Accounts:
1. **Master Switch & Workflow Toggles**: Enable Leave Management (`ON/OFF`), Require Substitute Assignment Before Approval, Allow Teacher Peer Suggestions, Require Peer Consent, HOD Self-Leave Upward Role (`ADMIN`), Multi-Tier Escalation Threshold (`5` days), Half-Day Split Slot (`Auto from Lunch Break` or manual slot index), Max Substitutions/Teacher/Week (`4`), Scoring Weight sliders.
2. **Editable Leave Type Policies Table**: Quick toggle/edit drawer per leave code (`CL`, `SL`, `DL`, `EL`, `RH`, `LWP`, `+ Add Custom Leave Code`) configuring quota days, half-day/period-wise switches, **`sandwichMode`** (`NONE` / `ENCLOSED_ONLY` / `ENCLOSED_AND_ADJACENT`), min notice days, retroactive allowance, and document rules.

#### Screen W3: Teacher Web Portal Parity (`/app/teacher`)
Adds **Leave & Coverage** and **Calendar Sync (`.ics`)** tabs directly inside `TeacherDashboardPage.tsx` so faculty on desktop browsers or without smartphones retain full feature parity.

---

## 5. 1.5 Phased Delivery Roadmap (Post-Approval)

Upon user sign-off of `TEACHER_APP_DISCOVERY.md` and `TEACHER_APP_DESIGN.md`:
- **Phase 2 — Shared Contracts & Backend Core (`@chronosai/shared-types` + `apps/server`)**:
  - Extract UTC `dateKeys.ts` & slot-time utilities to `shared-types`, add Leave/Substitution/Notification/Device schemas, implement models + reversible migration, hybrid mobile Bearer auth + device sessions, `LeaveRulesEngine` (with comprehensive Vitest matrix testing all UGC & sandwich edge cases), `SubstitutionRanker` (concurrency tests), `CalendarProjectionService` overlay, `.ics` feed, FCM push + optional SMTP dispatcher, and enhanced `/teacher/me/*` + `/leave/*` endpoints.
- **Phase 3 — Mobile App (`apps/mobile` Expo React Native iOS + Android)**:
  - Scaffold TypeScript Expo New Architecture app consuming `@chronosai/shared-types`, `DESIGN.md` light/dark theme tokens, `expo-secure-store` auth, `expo-sqlite` offline schedule/calendar cache + offline-queued idempotent writes, `Today` / `Timetable` / `Calendar` / `Leave` / `Profile & Alerts` screens, `POST_NOTIFICATIONS` + APNs setup, EAS Build config (`android` + `ios`), Jest/React Native Testing Library tests, and Android local + cloud EAS readiness checks.
- **Phase 4 — Web HOD/Admin Portal & Teacher Portal Parity (`apps/client`)**:
  - Add `/app/leaves` HOD Approval & Substitution Workbench, `/app/settings` Leave Policy Configurator, Teacher `/app/teacher` Leave & `.ics` tabs, `/account-deletion` public info route, unit tests, and full `/chrome-devtools` responsive verification at `1440`, `1280`, `1024`, `768`, and `390` px in Light & Dark themes (including 125%/150% Windows scaling behavior).
- **Phase 5 — End-to-End Integration, Store Packaging & Release Runbook**:
  - Full Playwright + Vitest + Solver CI verification (`npm run ci`), Docker staging validation, store compliance docs/metadata checklist, EAS submission profile, and final verified release report.
