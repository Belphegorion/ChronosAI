# SISTec-R Seed Data Audit & Verification Report

**Target:** `apps/server/src/seeds/sistecSeed.ts`, `apps/server/src/solver/solveRequestBuilder.ts`, and `apps/server/tests/sistec-seed.test.ts`  
**Scope:** End-to-end verification of the Sagar Institute of Science, Technology and Research (`SISTEC-R`, `JUL-DEC-2026`, `V-SEM-CSE-1` & `V-SEM-CSE-2`) showcase seed against the current schema, calendar engine, leave/substitution pipeline, disruption recovery engine, export endpoints, and Google OR-Tools CP-SAT solver.

---

## Summary of Issues Found

| ID | Severity | Component | Summary | Status |
|---|---|---|---|---|
| `SEED-01` | **High** | `sistecSeed.ts` (`Institution`) | Missing `workingWeekConfig` caused Mongoose to default to 5-day Mon–Fri (`day: 6` Saturday marked `HOLIDAY`), wiping out all Saturday classes in Calendar, Compliance, and Leave projections. | **Fixed** |
| `SEED-02` | **High** | `sistecSeed.ts` (`TimetableSlot`) | Seeded `Timetable` did not call `syncTimetableSlots()`, leaving `0` `TimetableSlot` occupancy documents and breaking incremental/warm-start re-solves and normalized slot queries. | **Fixed** |
| `SEED-03` | **High** | `solveRequestBuilder.ts` (`parentTimetableId`) | Warm-start/incremental slot loader selected non-existent `dayOfWeek`/`startSlotIndex`/`durationSlots` fields instead of `TimetableSlot` schema fields (`day`, `sessionStartSlot`, `sessionDuration`) and did not deduplicate multi-period lab slots. | **Fixed** |
| `SEED-04` | **Medium** | `sistecSeed.ts` (`Educator.qualifiedCourseIds`) | `8` of `66` `FACULTY_ABSENCE` disruption scenarios (`FAC-AM` & `FAC-NF` Days 1–3; `FAC-HY` & `FAC-NF2` Day 4) failed with `HTTP 422` due to concurrent parallel teaching with zero free qualified backups. | **Fixed** |
| `SEED-05` | **Medium** | `sistecSeed.ts` (`AcademicYear`, `Term`, `CalendarEvent`, `LeavePolicyConfig`) | Missing active `AcademicYear`, `Term` (`activeTimetableId`), regional `CalendarEvent` entries, and `LeavePolicyConfig` records left `/api/calendar/*` empty and forced compliance to fall back to 180-day full-year defaults (`compliant: false`). | **Fixed** |
| `SEED-06` | **Medium** | `sistecSeed.ts` (`purgeExistingSistecTenant`) | Cleanup only purged 16 legacy models and matched only `admin@sistec.ac.in`, leaving orphaned `TimetableSlot`, `GenerationRun`, `AcademicYear`, `Term`, `CalendarEvent`, `Leave*`, and `@sistec.ac.in` teacher records on re-seed. | **Fixed** |
| `SEED-07` | **High** | `calendarExportService.ts`, `AcademicCalendarPage.tsx` | Custom slot time calculators (`computeSlotTimeRange` / `computeSlotTiming`) added break minutes at `slot + duration`, causing Period 4 (`12:35-13:35`) and pre-lunch P3–P4 labs (`11:35-13:35`) before SISTec-R's 35m lunch break (`afterSlot: 4`) to export/render with a `14:10` end time (95m / 155m). | **Fixed** |
| `SEED-08` | **Medium** | `timetableController.ts` (`publish`), `timetableSolverAdapter.ts` | Re-solving and publishing a new SISTec-R timetable left `Term.activeTimetableId` pointing to the archived seeded v1 timetable (and left calendar cache stale), causing Calendar & Teacher views to serve the archived v1 schedule. | **Fixed** |
| `SEED-09` | **Medium** | `timetableController.ts` (`revert`) | Reverting timetable sessions stripped `courseOfferingId`, `studentGroupId`, and `dayOfWeek`/`startSlotIndex`/`durationSlots`, causing `syncTimetableSlots` to omit `courseOfferingId` and breaking subsequent `parentTimetableId` incremental warm-start builds. | **Fixed** |
| `SEED-10` | **Medium** | `verifyEmail.ts`, `env.ts`, `teacherAccountService.ts`, `teacherController.ts`, `authController.ts`, `sistec-seed.test.ts`, `verify-email.test.ts`, `.github/workflows/ci.yml` | `sistec.ac.in` was omitted from `TEST_SYNTHETIC_DOMAINS`, `EnvConfig.ENABLE_DNS_MX_CHECK` was ignored by `verifyEmail()`, `EnvConfigSchema` parsed empty/uppercase `ENABLE_DNS_MX_CHECK` values (`''`, `'TRUE'`) as `false`, and `verify-email.test.ts` relied on live DNS and failed when `ENABLE_DNS_MX_CHECK=false` was set in CI. | **Fixed** |
| `SEED-11` | **Medium** | `timetableController.ts` (`syncSlotsForTimetable`, `revert`) | Non-dry-run `disrupt`, `overrideSession`, `adjustDay`, and `revert` mutations on `PUBLISHED` timetables synced `TimetableSlot` without invalidating the tenant calendar cache (`invalidateTenantCalendarCache`), serving stale cached sessions for 5 minutes; `revert` also dropped populated `courseOfferingId._id`/`studentGroupId._id` objects. | **Fixed** |

---

## Detailed Issue Analysis & Root Causes

### 1. `SEED-01` — 6-Day Mon–Sat `timeConfig` vs 5-Day Mon–Fri `workingWeekConfig` Default
- **Root Cause:** `sistecSeed.ts` configured `timeConfig.days = [1, 2, 3, 4, 5, 6]` (Monday–Saturday, `09:35`, `6 × 60m`, `35m` lunch break after Period 4) but omitted `workingWeekConfig`. `InstitutionSchema` defaults `workingWeekConfig` to `cloneDefaultWorkingWeekConfig([...DEFAULT_TIME_CONFIG.days])`, where `DEFAULT_TIME_CONFIG.days` is `[1, 2, 3, 4, 5]`, marking `day: 6` (Saturday) as `HOLIDAY`.
- **Observed Failure (Before Fix):**
  - `GET /api/calendar/range?from=2026-09-07&to=2026-09-13&includeSessions=true` returned `2026-09-12 (dow=6): WEEKLY_OFF: sessions=0` instead of the 11 scheduled Saturday sessions (12 period-hours).
  - `GET /api/calendar/teaching-summary` dropped all 15 Saturdays (`effectiveTeachingDays: 75`, `scheduledHours: 450` vs `requiredHours: 540`, `shortfallHours: 90`, `compliant: false`).
  - Leave preview/submission treated Saturday as `WEEKLY_OFF` (`countedWeight: 0`, `impactedSessionCount: 0`).
- **Fix:** Explicitly populate `workingWeekConfig: cloneDefaultWorkingWeekConfig([1, 2, 3, 4, 5, 6])` and `leaveSettings: cloneDefaultInstitutionLeaveSettings()` in `seedSistecShowcase()`.

### 2. `SEED-02` & `SEED-03` — Missing `TimetableSlot` Sync + Warm-Start Field Mismatch
- **Root Cause:**
  1. `sistecSeed.ts` inserted the `Timetable` document directly without invoking `syncTimetableSlots(timetable, electiveOfferingIds)`.
  2. `buildSolveRequest(institutionId, { parentTimetableId })` in `apps/server/src/solver/solveRequestBuilder.ts` queried `TimetableSlot` selecting `dayOfWeek`, `startSlotIndex`, and `durationSlots` — whereas `TimetableSlotSchema` stores `day`, `sessionStartSlot`, and `sessionDuration` (one document per occupied period, linked by `sessionId`).
- **Observed Failure (Before Fix):**
  - `TimetableSlot` count after `seedSistecShowcase()` was `0`.
  - `buildSolveRequest(institutionId, { parentTimetableId, incrementalMode: true, fixedOfferingIds })` returned `warmStartSessions: 0` and `fixedSessions: 0` even after syncing slots.
- **Fix:**
  1. Call `syncTimetableSlots(timetable, new Set([off1_Elec._id.toString(), off2_Elec._id.toString()]))` in `sistecSeed.ts`, producing all `72` period-slot rows with `isElective: true` on the 6 parallel elective slots.
  2. Update `solveRequestBuilder.ts` to read `day ?? dayOfWeek`, `sessionStartSlot ?? startSlotIndex`, and `sessionDuration ?? durationSlots`, and deduplicate multi-period sessions by `sessionId`.

### 3. `SEED-04` — Disruption Recovery Qualification Deadlocks on Concurrent Sessions
- **Root Cause:** Exhaustive matrix testing across all `11 educators × 6 days` (`FACULTY_ABSENCE`) and `6 venues × 6 days` (`VENUE_UNAVAILABLE`) showed:
  - `DA-CS-ELEC` (`FAC-AM`, CSE-1) and `CS-DA-ELEC` (`FAC-NF`, CSE-2) run in parallel at Mon P6, Tue P2, Wed P3, and only `FAC-AM` and `FAC-NF` were qualified for those courses — making substitution impossible when either was absent.
  - `MINOR-P1` (`FAC-HY`, CSE-1 Thu P3) and `MINOR-PROJ` (`FAC-NF2`, CSE-2 Thu P3–P4) overlap on Thursday P3, and only `FAC-HY` and `FAC-NF2` were qualified for Minor Project courses.
- **Fix:** Expanded `qualifiedCourseIds` across departmental CSE faculty (`eduHimanshu`, `eduAnita`, `eduAnkur`) so every course has an available, non-clashing qualified backup. All `66/66` educator absence scenarios and `36/36` venue unavailability scenarios now resolve with `HTTP 200` and zero conflicts.

### 4. `SEED-05` — Missing Academic Year, Term, Holidays, and Leave Policies
- **Root Cause:** `sistecSeed.ts` did not seed `AcademicYear`, `Term`, `CalendarEvent`, or `LeavePolicyConfig`, nor link `academicYearId`/`termId` on `Timetable` and `activeTimetableId` on `Term`. Furthermore, `Institution.academicYear` is `'JUL-DEC-2026'`, causing `leavePolicyService`'s fallback `Number.parseInt(yearName.slice(0, 4), 10)` to evaluate `NaN` when no `AcademicYear` document exists.
- **Fix:** Seed active `AcademicYear` (`2026-2027`), active `Term` (`JUL-DEC-2026`, `ODD`, `2026-09-07`..`2026-12-26`, `minTeachingDays: 90`, `minTeachingWeeks: 15`, `activeTimetableId: timetable._id`), 4 regional `CalendarEvent` records (Gandhi Jayanti, Dussehra, Karwa Chauth RH, Diwali Vacation), and default `LeavePolicyConfig` records (`CL`, `SL`, `DL`, `EL`, `RH`, `LWP`).

### 5. `SEED-06` — Incomplete Tenant Purge on Idempotent Re-Seed
- **Root Cause:** `purgeExistingSistecTenant()` deleted only 16 collections and queried only `admin@sistec.ac.in`.
- **Fix:** Expanded `purgeExistingSistecTenant()` to query `/@sistec\.ac\.in$/i` users as well, remove any leftover import upload files, and purge all 36 tenant-owned collections (`TimetableSlot`, `GenerationRun`, `SolverJob`, `AIConstraintAudit`, `AcademicYear`, `Term`, `CalendarEvent`, `CalendarDayException`, `ExamTimetable`, `ImportSession`, `ImportIssue`, `DevicePushToken`, `LeavePolicyConfig`, `LeaveBalance`, `LeaveLedgerEntry`, `LeaveDayOccupancy`, `LeaveRequest`, `LeaveAttachment`, `SubstitutionAssignment`, `Notification`, etc.).

### 6. `SEED-07` — Break-Adjacent Slot End-Time Bleed (`12:35–14:10` instead of `12:35–13:35`)
- **Root Cause:** `computeSlotTimeRange` in `apps/server/src/services/calendarExportService.ts` and `computeSlotTiming` in `apps/client/src/pages/AcademicCalendarPage.tsx` computed end minutes as `getStartMinutes(slotIdx + durationSlots)`, which includes any break configured at `afterSlot === slotIdx + durationSlots`. On SISTec-R (`09:35`, `60m`, Lunch Break `35m` after Period 4), Period 4 (`slot=3, duration=1`) and pre-lunch 2h labs (`slot=2, duration=2`) spilled across the 35-minute lunch break to `14:10`.
- **Fix:** Replaced both local calculators with the canonical `computeSlotTimeWindow` helper from `@chronosai/shared-types`.

### 7. `SEED-08` & `SEED-09` — Publish Term Sync & Revert `courseOfferingId` Preservation
- **Root Cause:**
  1. `persistSolveResult()` in `apps/server/src/solver/timetableSolverAdapter.ts` omitted `academicYearId`/`termId`, and `publish()` in `apps/server/src/controllers/timetableController.ts` archived v1 without updating `Term.activeTimetableId` or invalidating the calendar cache — stranding Calendar/Teacher projections on the archived seeded timetable after re-solve + publish.
  2. `revert()` in `apps/server/src/controllers/timetableController.ts` dropped `courseOfferingId` and `studentGroupId` when reconstructing reverted sessions, causing `syncTimetableSlots` to drop `courseOfferingId` and breaking subsequent `parentTimetableId` warm-start builds.
- **Fix:** Synced `academicYearId`/`termId` in `persistSolveResult()`, synced `Term.activeTimetableId` + `invalidateTenantCalendarCache()` in `publish()`, and preserved `courseOfferingId`, `studentGroupId`, and canonical slot aliases in `revert()`.

### 8. `SEED-10` — Offline/Slow-DNS `422` on Teacher Provisioning (`sistec.ac.in`), `ENABLE_DNS_MX_CHECK` Parsing & Offline-Safe Verification
- **Root Cause:**
  1. `apps/server/src/utils/verifyEmail.ts` defines `TEST_SYNTHETIC_DOMAINS` so `NODE_ENV === 'test'` suites do not depend on live external DNS MX queries for seeded institutional domains, but `sistec.ac.in` was missing from that allowlist. In offline, sandboxed, or slow-DNS environments (>3s `DNS_TIMEOUT_MS`), `POST /api/teachers/provision` for `FAC-HY` (`himanshu.yadav@sistec.ac.in`) at `tests/sistec-seed.test.ts:513` failed MX resolution and returned `HTTP 422 Email Verification Failed`.
  2. `EnvConfig.ENABLE_DNS_MX_CHECK` was configured as `false` in several test suites (`teacher-accounts.test.ts`, `app-version-policy.test.ts`, `teacher-query-efficiency.test.ts`), yet `authController`, `teacherController`, and `provisionTeachersBulk` never forwarded `config.ENABLE_DNS_MX_CHECK` to `verifyEmail()`, which only checked `process.env.ENABLE_DNS_MX_CHECK`.
  3. `EnvConfigSchema` in `packages/shared-types/src/env.ts` parsed empty or uppercase `ENABLE_DNS_MX_CHECK` values (`''`, `'TRUE'`) as `false`, silently disabling MX checks.
  4. `tests/verify-email.test.ts` relied on live public DNS and omitted explicit `enableDnsMxCheck: true` / `ENABLE_DNS_MX_CHECK: true`, failing 2 assertions whenever `ENABLE_DNS_MX_CHECK=false` was set in the environment or `.github/workflows/ci.yml`.
- **Fix:**
  1. Added `'sistec.ac.in'` to `TEST_SYNTHETIC_DOMAINS` in `verifyEmail.ts`.
  2. Added `VerifyEmailOptions` (`{ enableDnsMxCheck?: boolean }`) to `verifyEmail()` and wired `config.ENABLE_DNS_MX_CHECK` through `authController.ts`, `teacherController.ts`, and `teacherAccountService.ts`, plus set `ENABLE_DNS_MX_CHECK: false` on `testConfig` in `sistec-seed.test.ts`.
  3. Normalized `ENABLE_DNS_MX_CHECK` in `packages/shared-types/src/env.ts` (empty string -> `undefined`, case-insensitive `'true'`/`'1'`/`'false'`/`'0'`).
  4. Mocked `dns.promises.resolveMx` deterministically and passed explicit `enableDnsMxCheck: true` / `ENABLE_DNS_MX_CHECK: true` in `apps/server/tests/verify-email.test.ts`, allowing `.github/workflows/ci.yml` to retain `ENABLE_DNS_MX_CHECK: 'false'` safely for all other suites.

### 9. `SEED-11` — Stale Calendar Cache After Schedule Mutations & Populated `courseOfferingId` Unwrap in `revert()`
- **Root Cause:**
  1. `syncSlotsForTimetable()` in `apps/server/src/controllers/timetableController.ts` (called by `disrupt`, `overrideSession`, `adjustDay`, and `revert`) synced `TimetableSlot` rows without calling `invalidateTenantCalendarCache()`. When `GET /api/calendar/range?includeSessions=true` had cached a `PUBLISHED` schedule, subsequent disruption/override/revert mutations continued serving stale cached sessions for up to 300 seconds.
  2. `revert()` read `s.courseOfferingId` and `s.studentGroupId` directly instead of unwrapping `._id`, dropping populated offering/group IDs sent by clients.
- **Fix:**
  1. Updated `syncSlotsForTimetable()` to call `invalidateTenantCalendarCache(timetable.institutionId.toString(), redisUrl)` whenever `timetable.status === 'PUBLISHED'`, passing `config.REDIS_URL` from all mutation handlers.
  2. Updated `revert()` to unwrap `s.courseOfferingId?._id || s.courseOfferingId` and `s.studentGroupId?._id || s.studentGroupId`.
