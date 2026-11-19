# ChronosAI Implementation Log

This log tracks the progress of the ChronosAI v2 Multi-Tenant SaaS implementation, milestone by milestone, against `docs/plan/*` and `docs/plan/10-adr/*`.

---

## Preflight Record
- **Date**: 2026-11-19
- **Approved Plan**: `docs/plan/09-task-breakdown.md` and ADRs 0001–0004 verified.
- **Baseline Test Status**:
  - `apps/client`: `tsc && vite build` passed (2150 modules transformed, zero errors).
  - Python baseline (`generate_and_export_timetables.py`): 100% Conflict-Free verified across 4 cohorts and 37 sessions. PDF/CSV/JSON/HTML batch export successful.
- **Git Branch**: Initialized repository and created branch `feat/multi-tenant-v2`.

---

## Milestone 0: Foundation (Monorepo & Shared Types)
- **Status**: COMPLETED
- **Date**: 2026-11-19
- **Tasks Delivered**:
  - **TASK-101 (Shared DTO & Zod Schemas)**: Implemented complete typed domain contract in `packages/shared-types` (`TimeConfig`, `Institution`, `User`, `Department`, `Program`, `Cohort`, `StudentGroup`, `Venue`, `VenueType`, `Educator`, `Course`, `CourseOffering`, `ElectiveBasket`, `DynamicHODRule`, `Timetable`, `Session`, `SolveRequestPayload`, `FeasibilityReport`, `AuditLog`, `EnvConfig`).
  - **Fail-Fast Environment Validation**: Built `validateEnv()` with `EnvironmentValidationError` throwing actionable error diagnostics when secrets or database URIs are missing. Created root `.env.example`.
  - **Monorepo Plumbing**: Root `package.json` with npm workspaces (`packages/*`, `apps/*`), shared `tsconfig.base.json`, flat `eslint.config.js` with TypeScript and globals support.
  - **Server Scaffold**: Express app (`apps/server`) with Helmet, CORS, Cookie-Parser, and RFC 7807 Problem Details. Added `/health` and `/` endpoints. Replaced broken `ts-node/esm` dev loader with `tsx watch` and added fallback root `.env` path resolution.
  - **Solver Scaffold**: FastAPI microservice (`apps/solver`) with `/health` endpoint, `Dockerfile`, and `requirements.txt`.
  - **Container Orchestration**: `docker-compose.yml` defining MongoDB 7.0, Redis 7.4-alpine, and Solver microservice with automated health checks.
  - **Client & Workspaces Integration**: Linked `@chronosai/shared-types` in `apps/client/package.json`; wired root `npm run dev` to boot server and client concurrently; integrated Python solver unittest discovery into root `npm test`.
- **Verification Gates**:
  - `npm run typecheck`: Green (0 errors across `packages/shared-types`, `apps/server`, `apps/client`).
  - `npm run lint`: Green (0 errors, 0 warnings across monorepo).
  - `npm test`: Green (28/28 tests passing in Vitest; 23 in shared-types, 5 in server) + 2/2 in Python solver suite.
  - Python solver tests: Green (2/2 tests passing in `apps/solver/tests/test_health.py`).
  - `npm run build`: Green (all packages compiled cleanly).
  - `npm run dev`: Verified live concurrent startup of both server and client without errors.
  - `docker compose config`: Green (valid configuration).
  - `npm run ci`: 100% green pass end-to-end.
- **Deviations from Plan**: None.
- **Next Milestone**: Milestone 1 — Tenancy + Auth (backend).

---

## Milestone 1: Tenancy + Auth Backend (`apps/server`)
- **Status**: COMPLETED
- **Date**: 2026-11-19
- **Tasks Delivered**:
  - **TASK-201 (Tenant-Scoping Mongoose Plugin & AsyncLocalStorage Seam)**:
    - Implemented `TenantContext` using Node.js `AsyncLocalStorage` in `apps/server/src/tenancy/tenantContext.ts`.
    - Implemented `tenantScopingPlugin` in `apps/server/src/plugins/tenantScopingPlugin.ts` intercepting queries (`find`, `findOne`, `findOneAndUpdate`, `findOneAndDelete`, `countDocuments`, `deleteMany`, `updateMany`, etc.), document validation, and batch `insertMany` to auto-inject active `institutionId`.
    - Added `{ skipTenantScoping: true }` bypass option for global system queries (user lookup during login, password reset).
  - **Mongoose Data Models**:
    - `Institution` in `apps/server/src/models/Institution.ts`: schema with global unique indexes on `code` and `slug`, `timeConfig`, `terminology`, `signatories`, and `onboarding` lifecycle tracking.
    - `User` in `apps/server/src/models/User.ts`: tenant-scoped schema with compound index `{ institutionId: 1, email: 1 }` (unique), global unique `email`, and `{ institutionId: 1, role: 1 }`.
    - `RefreshToken` in `apps/server/src/models/RefreshToken.ts`: tenant-scoped schema with unique `tokenHash` index, `{ userId: 1, expiresAt: 1 }`, and automated MongoDB TTL index (`expireAfterSeconds: 0`).
  - **Cryptographic & Auth Utilities**:
    - Argon2id password hashing (memory: 64MB, iterations: 3, parallelism: 4) and verification in `apps/server/src/utils/crypto.ts`.
    - 15-minute stateless JWT access tokens containing `{ userId, institutionId, role, departmentId }`.
    - Cryptographically random 64-char refresh tokens hashed with SHA-256 for persistent database storage.
    - Secure `httpOnly`, `SameSite=Strict` cookie handlers.
  - **TASK-203 (Auth Controller & Endpoints)**:
    - `POST /api/auth/signup`: atomic institution + root ADMIN user creation, Argon2id hashing, and httpOnly cookie generation.
    - `POST /api/auth/login`: Argon2id password verification, updates `lastLoginAt`, returns generic 401 on bad credentials (preventing username enumeration).
    - `POST /api/auth/refresh`: token pair rotation with **Atomic Breached Token Reuse Detection Tripwire** (`findOneAndUpdate` atomic mutation prevents concurrent rotation race conditions; replaying revoked tokens immediately invalidates all active sessions for the compromised user account).
    - `POST /api/auth/logout`: refresh token invalidation and cookie purging (with `secure: isProduction` cookie clearing).
    - `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`: single-use 30-min hashed token lifecycle with atomic single-use consumption and session revocation.
    - `POST /api/auth/verify-email`: hashed token verification with atomic single-use consumption.
    - `POST /api/auth/invite`: ADMIN-restricted user invitation issuing 7-day secure tokens with password reset activation.
    - `GET /api/auth/me`: authenticated profile and institution inspection.
  - **RBAC & Security Middleware**:
    - `authenticate`: verifies JWT, extracts claims, isolates error handling, and runs downstream handlers inside active `TenantContext`.
    - `requireRole`: strictly blocks non-permitted roles with 403 Forbidden RFC 7807 problem details.
    - `requireDepartmentScope`: confines HOD actions to their assigned department and rejects unassigned HODs.
    - `createAuthRateLimiters`: express-rate-limit protecting against brute force (10 login / 5 signup per 15 min per IP; fully testable via test options).
  - **Verification Suites in `apps/server/tests/`**:
    - `tests/tenancy.test.ts` (8 tests): automated query injection, save stamping, batch insertion, tenant spoofing prevention, fail-closed query check, and aggregation scoping.
    - `tests/auth.test.ts` (25 tests): signup, transactional cleanup, non-Latin institution slug generation, login, Argon2id validation, atomic refresh rotation, concurrency race tripwire, expired refresh/access/reset/verify tokens, logout, password reset, email verification, user invite lifecycle, `/me` profile.
    - `tests/idor.test.ts` (6 tests): cross-tenant IDOR attack suite verifying that Tenant A is strictly blocked (404 Not Found) from reading, updating, deleting Tenant B's data, or inviting users into Tenant B.
    - `tests/rbac.test.ts` (12 tests): role escalation prevention, unassigned HOD rejection, HOD departmental boundary enforcement, downstream synchronous error propagation, and token tampering rejection.
    - `tests/rateLimit.test.ts` (2 tests): automated rate limit enforcement on `/login` and `/signup` returning 429 Too Many Requests with RFC 7807 problem details.
    - `tests/health.test.ts` (5 tests): service health check verification.
- **Verification Gates**:
  - `npm run typecheck`: Green (0 errors across `packages/shared-types`, `apps/server`, `apps/client`).
  - `npm run lint`: Green (0 errors, 0 warnings across monorepo).
  - `npm test`: Green (83/83 tests passing: 23 in shared-types, 58 in server, 2 in solver).
  - `npm run build`: Green (all packages compiled cleanly).
  - `npm run ci`: 100% green pass end-to-end.
- **Deviations from Plan**: None.
- **Next Milestone**: Milestone 2 — Landing + Auth UI (frontend).

