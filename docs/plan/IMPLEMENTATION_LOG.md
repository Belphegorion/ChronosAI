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

---

## Milestone 2: Landing + Auth UI (`apps/client`)
- **Status**: COMPLETED
- **Date**: 2026-11-19
- **Tasks Delivered**:
  - **TASK-401 (Public Landing Page Assembly & Motion Architecture)**:
    - Built comprehensive conversion surface in `apps/client/src/pages/LandingPage.tsx` strictly conforming to `docs/plan/06-landing-design-plan.md`.
    - Integrated sticky navigation bar (`<nav>`) with titanium monogram, `CP-SAT` status pill, smooth scroll anchor links (`#how-it-works`, `#constraints`, `#disruptions`, `#exports`, `#faq`), 3-state theme toggler (`System` / `Light` / `Dark`), and touch targets &ge; 44px.
    - Section 2.1 Hero with status beacon `OR-TOOLS CP-SAT • ZERO-CLASH GUARANTEED`, balanced `h1`, pretty subcopy, and dual tactile CTAs (`Start free setup` and `Explore live demo`).
    - Section 2.2 Proof strip with 4 monospace telemetry gauges (`[ 0 DOUBLE-BOOKINGS ]`, `[ < 8s SOLVE TIME ]`, `[ A4 WALL CHARTS ]`, `[ EXCEL & CSV BOM ]`).
    - Section 2.3 How It Works featuring 4 asymmetric progression cards (Define Grid, Ingest Curriculum, CP-SAT Optimization, Publish Wall Charts).
    - Section 2.4 Neuro-symbolic constraint showcase comparing plain-English administrative policies directly with compiled SAT invariants (`X[s,v,t] == 1 => X[s',v,t+1] == 1`).
    - Section 2.5 Emergency faculty disruption recovery interactive comparison (Dr. Vikram Kapoor medical leave reassigned to Prof. Neha Sharma).
    - Section 2.6 A4 landscape vector wall chart preview with institutional letterhead and Dean of Academic Affairs attestation block.
    - Section 2.7 Accessible semantic FAQ accordion with `<details>`/`<summary>` elements and architectural high-contrast footer.
  - **TASK-402 (Hero Real DOM Mini-Grid Solver Simulation)**:
    - Created `apps/client/src/components/HeroSolverSimulation.tsx` in real DOM (`<div>` table cells, zero canvas or video bloat).
    - GSAP timeline animation driving clash detection, slide translation with spring physics into empty slot, and status beacon transition into verified green `100% CLASH-FREE PROVEN (0.0% GAP)`.
    - Hardware motion invariants: zero `transition: transform` on animated nodes, transform and opacity only, automatic instant optimal fallback when `prefers-reduced-motion` is active.
  - **TASK-403 (Auth Screens & Route Guards Hierarchy)**:
    - Integrated React Router v7 (`react-router-dom: ^7.18.6`).
    - Implemented `AuthContext` in `src/context/AuthContext.tsx` handling session rehydration via `GET /api/auth/me`, login, signup, logout, and instant sandbox demo mode (`demoLogin()`).
    - Implemented `ThemeContext` in `src/context/ThemeContext.tsx` supporting 3-state system/light/dark mode with graceful fallback.
    - Implemented strict route guards in `src/routes/guards.tsx`:
      - `PublicOnlyRoute`: prevents authenticated users from re-entering `/login` and `/signup`, redirecting to `/app` or `/onboarding`.
      - `OnboardingGuard`: redirects unauthenticated users to `/login`, and redirects complete onboarding to `/app`.
      - `WorkspaceGuard`: redirects unauthenticated users to `/login`, and redirects in-progress onboarding to `/onboarding`.
      - `AdminGuard`: gates `/app/settings/*` to `ADMIN` role only.
    - Built split-layout accessible auth screens with inline validation, show/hide password buttons, RFC 7807 problem details banners, and correct autocomplete attributes:
      - `LoginPage` (`/login`): credentials validation, RFC 7807 error banner, quick-access "Explore Demo Campus (Instant)" button.
      - `SignupPage` (`/signup`): institution name & code validation, admin credentials, interactive password complexity checklist.
      - `ForgotPasswordPage` (`/forgot-password`): recovery token request with generic security confirmation feedback.
      - `ResetPasswordPage` (`/reset-password`): token query parameter handling and new password validation.
    - Built `OnboardingPage` (`/onboarding`), `SettingsPage` (`/app/settings`), and `NotFoundPage` (`404`).
    - Preserved existing `WorkspacePage` (`/app`) visual design, conflict auditing, and telemetry HUD without alteration.
    - Integrated Lenis smooth scrolling with fine pointer gating and `destroyLenis()` cleanup on `LandingPage`.
    - Hardened interactive elements across all landing and auth pages to ensure minimum 44x44px touch targets.
    - Re-architected `HeroSolverSimulation` to execute mini-grid solver simulation purely via GSAP transform and opacity with zero React state re-renders and zero `act()` test warnings.
    - Resolved critical error handling bug in `AuthContext.tsx` where RFC 7807 problem details from backend were overwritten with generic Network Error status 0.
    - Configured Vite `manualChunks` separating `vendor` and `motion` runtimes, eliminating chunk size warnings.
  - **Verification Suites in `apps/client/tests/`**:
    - `tests/routes.test.tsx` (12 tests): route guard matrix across unauthenticated, authenticated complete, authenticated in-progress, role restrictions, and 404 routing.
    - `tests/auth-context.test.tsx` (6 tests): session rehydration, login 200, login 401 RFC 7807 retention, offline network failure, signup 409 conflict, and demo mode.
    - `tests/auth-forms.test.tsx` (14 tests): form field validation, show/hide password toggle, instant demo login, RFC 7807 error banner presentation, and automated `axe-core` accessibility scans across all public auth pages (LoginPage, SignupPage, ForgotPasswordPage, ResetPasswordPage, NotFoundPage).
    - `tests/landing.test.tsx` (10 tests): semantic landmarks, zero em-dash rule, proof telemetry, progression cards, SAT clauses, `prefers-reduced-motion: reduce` verification, and automated `axe-core` accessibility scan (0 violations).
- **Verification Gates**:
  - `npm run typecheck`: Green (0 errors across `packages/shared-types`, `apps/server`, `apps/client`).
  - `npm run lint`: Green (0 errors, 0 warnings across monorepo).
  - `npm test`: Green (125/125 tests passing: 23 in shared-types, 42 in client, 58 in server, 2 in solver).
  - `npm run build`: Green (dist assets: 154.25 kB gzipped JS, 8.48 kB CSS, meeting < 160 kB budget with zero chunk warnings).
  - `npm run ci`: 100% green pass end-to-end.
- **Deviations from Plan**: None.
- **Next Milestone**: Milestone 3 — Parameterized Solver Microservice (`apps/solver`) / Academic Data APIs (`apps/server`).


