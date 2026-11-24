# ChronosAI Backend Audit: Requirement Traceability Matrix

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Scope**: Full Monorepo Requirement Mapping vs. Implementation Code & Tests

---

## 1. Domain Specification Traceability Table

| Req ID | Requirement Description | Server Controller / Service | Solver Mathematical Engine | Data Model | Test Verification | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **AUTH-01** | Multi-tenant user login with Argon2id | `authController.login` | N/A | `User.ts`, `RefreshToken.ts` | `auth.test.ts` (Vitest) | **VERIFIED** |
| **AUTH-02** | JWT Access & Refresh token rotation | `tokens.ts`, `authController.refresh` | N/A | `RefreshToken.ts` | `auth.test.ts` (Vitest) | **VERIFIED** |
| **AUTH-03** | Token revocation on user logout | `authController.logout` | N/A | `RefreshToken.ts` | `auth.test.ts` (Vitest) | **DEFECT (P1)** (Cookie path mismatch) |
| **AUTH-04** | Password reset via email token | `authController.forgotPassword` | N/A | `User.ts` | `auth.test.ts` (Vitest) | **PARTIAL** (Dev mode only; no SMTP) |
| **AUTH-05** | Role-based authorization guards | `authMiddleware.ts` (`requireRole`) | N/A | `User.ts` (Role Enum) | `rbac.test.ts` (Vitest) | **VERIFIED** |
| **ACAD-01** | Multi-department hierarchical CRUD | `academicControllers.ts` | N/A | `Department.ts`, `Program.ts` | `academic.test.ts` (Vitest) | **VERIFIED** |
| **ACAD-02** | Student cohort sizing & semester mapping | `academicControllers.ts` | N/A | `Cohort.ts` | `academic.test.ts` (Vitest) | **VERIFIED** |
| **ACAD-03** | Faculty capacity & unavailable slot blocks| `academicControllers.ts` | `solver_engine.py` (Slot Invariant) | `Educator.ts` | `test_engine.py` (Python) | **VERIFIED** |
| **ACAD-04** | Physical venue capacity & type validation | `academicControllers.ts` | `solver_engine.py` (Venue Invariant)| `Venue.ts` | `test_engine.py` (Python) | **VERIFIED** |
| **ACAD-05** | Course offerings with lab block duration | `academicControllers.ts` | `solver_engine.py` (Lab Invariant)  | `CourseOffering.ts` | `fuzz_runner.py` (Audit) | **VERIFIED** |
| **ACAD-06** | Pre-delete referential integrity checks | `academicControllers.ts` | N/A | Multiple | None | **MISSING (P1)** |
| **SOLV-01** | Zero educator double-booking | `timetableSolverAdapter.ts` | `solver_engine.py:312-325` | `Timetable.ts` | `solver_validator.py` (130/130) | **VERIFIED** |
| **SOLV-02** | Zero room / venue double-booking | `timetableSolverAdapter.ts` | `solver_engine.py:330-345` | `Timetable.ts` | `solver_validator.py` (130/130) | **VERIFIED** |
| **SOLV-03** | Zero student cohort timetable clashes | `timetableSolverAdapter.ts` | `solver_engine.py:350-365` | `Timetable.ts` | `solver_validator.py` (130/130) | **VERIFIED** |
| **SOLV-04** | Mandatory multi-period lab contiguousness| `timetableSolverAdapter.ts` | `solver_engine.py:390-415` | `Timetable.ts` | `solver_validator.py` (130/130) | **VERIFIED** |
| **SOLV-05** | Educator daily workload capacity limits | `timetableSolverAdapter.ts` | `solver_engine.py:420-435` | `Timetable.ts` | `solver_validator.py` (130/130) | **VERIFIED** |
| **SOLV-06** | Educator soft idle-gap minimization | `timetableSolverAdapter.ts` | `solver_engine.py:638-669` | `Timetable.ts` | `benchmark_solver.py` (Audit)| **BOTTLENECK (P1)** |
| **SOLV-07** | Infeasibility diagnostic & MUS extraction| `timetableSolverAdapter.ts` | `conflict_detector.py:45-120` | `Timetable.ts` | `fuzz_results.json` (90/90) | **VERIFIED** |
| **SOLV-08** | Dynamic HOD custom rule compilation | `timetableSolverAdapter.ts` | `rule_compiler.py:30-95` | `DynamicHODRule.ts`| `test_rules.py` (Python) | **VERIFIED** |
| **SOLV-09** | Disruption schedule repair (minimal perturbation)| `timetableSolverAdapter.ts` | `disruption_engine.py:40-110` | `Timetable.ts` | `test_disruption.py` (Python)| **VERIFIED** |
| **SOLV-10** | Asynchronous solver job processing | `timetableController.ts` | N/A | N/A | None | **MISSING (P1)** (HTTP sync) |
| **EXPO-01** | PDF Wall-Chart generation (A3/A4) | `exportController.ts` | N/A | `Timetable.ts` | `export.test.ts` (Vitest) | **VERIFIED** |
| **EXPO-02** | Master timetable CSV export | `exportController.ts` | N/A | `Timetable.ts` | `export.test.ts` (Vitest) | **DEFECT (P1)** (Formula injection) |
| **EXPO-03** | Department-filtered timetable export | `exportController.ts` | N/A | `Timetable.ts` | `export.test.ts` (Vitest) | **VERIFIED** |
| **AUDT-01** | Multi-tenant audit trail logging | `auditLogger.ts` | N/A | `AuditLog.ts` | `audit.test.ts` (Vitest) | **VERIFIED** |

---

## 2. Gap & Defect Traceability Summary

1. **AUTH-03 (Broken Logout Token Invalidation)**:
   - Trace: `tokens.ts:44` sets cookie path `/api/auth/refresh`. When `POST /api/auth/logout` is hit, browser strips the cookie. Token remains unrevoked in MongoDB.
2. **AUTH-04 (Password Recovery Email Delivery)**:
   - Trace: `authController.ts:125` emits `debugResetToken` in non-prod. In production, logs to console but sends zero outbound emails.
3. **ACAD-06 (Referential Integrity on Deletion)**:
   - Trace: `academicControllers.ts` lacks pre-delete validation queries, resulting in orphaned foreign IDs in active offerings and published timetables.
4. **SOLV-06 (Solver Gap Optimization Scaling Limit)**:
   - Trace: `solver_engine.py:638` creates combinatorial big-M boolean variables causing 2.8GB RSS spikes and 30s timeouts on instances $\ge 200$ sessions.
5. **SOLV-10 (Synchronous Solver Blocking)**:
   - Trace: `timetableSolverAdapter.ts:63` awaits Python solve synchronously via Axios without BullMQ or background worker queues.
6. **EXPO-02 (CSV Formula Injection)**:
   - Trace: `exportController.ts:82` lacks prefix escaping for formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`).
