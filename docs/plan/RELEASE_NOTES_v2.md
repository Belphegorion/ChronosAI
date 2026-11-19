# ChronosAI v2.0.0 Release Notes — Multi-Tenant University SaaS Architecture

**Release Date**: November 20, 2026  
**Codename**: Titan Horizon  
**Milestones Delivered**: Milestones 0 through 8  

---

## 1. Executive Summary

ChronosAI v1 originated as a static, single-institution proof-of-concept demonstrating Google OR-Tools CP-SAT solving against a fixed CSE/ECE dataset (`initialTimetableData.ts`).

**ChronosAI v2.0.0** completely redesigns and rebuilds the platform into an **Enterprise Multi-Tenant Academic Timetable & Disruption Management SaaS**. Any collegiate institution can now onboard self-service, define custom academic operating structures (days, periods, breaks), batch-ingest curriculum via validated CSVs, formulate dynamic HOD soft and hard constraints, execute SAT clash-free optimization in under 5 seconds, autonomously resolve sudden faculty and room disruptions, and stream vector PDF wall charts with official Dean signatories.

---

## 2. Key Architectural Transitions: v1 vs v2

| Dimension | ChronosAI v1 (Demo Prototype) | ChronosAI v2.0.0 (Enterprise SaaS) |
|---|---|---|
| **Architecture** | Single-college static script | Multi-Tenant Monorepo (`apps/*`, `packages/*`) |
| **Data Isolation** | None (Single global scope) | Fail-closed `tenantScopingPlugin` via Node `AsyncLocalStorage` |
| **Authentication** | None (Public demo) | Argon2id + rotating `httpOnly` JWT cookies + token reuse tripwire |
| **Time Structure** | Fixed 5-day / 8-period matrix | Fully dynamic: 4–7 operating days, 4–12 periods, arbitrary break offsets |
| **Curricular Ingestion**| Hardcoded in TypeScript code | Atomic transactional CSV upload with row-level error manifests |
| **Feasibility Analysis**| Post-solve error reporting | Pre-solve Feasibility Meter (catches 100% of arithmetic deficits) |
| **Disruption Recovery** | Manual timetable rewrite | Autonomous Minimal-Perturbation Engine ($\ge 97\%$ retention) |
| **Export Formats** | Client-rendered basic views | Publication-ready A4 landscape vector PDF wall charts & UTF-8 BOM CSV |
| **Compliance & Audit** | No audit records | Structured immutable Audit Logging with compound indexing (`TASK-801`) |
| **Containerization** | Unconfigured | Production multi-stage Dockerfiles & `docker-compose.prod.yml` |

---

## 3. Detailed Milestone Breakdown

### Milestone 0: Foundation & Shared Types
- Shared typed domain models in `packages/shared-types` (`TimeConfig`, `Institution`, `User`, `Cohort`, `Educator`, `Course`, `Timetable`, `AuditLog`, etc.).
- Fail-fast environment variable validation throwing actionable diagnostics if secrets or database URIs are missing.
- Root npm workspaces setup with flat `eslint.config.js` and unified TypeScript configuration.

### Milestone 1: Tenancy & Authentication Engine (`apps/server`)
- Mongoose `tenantScopingPlugin` automatically injecting `institutionId` into every database operation.
- Argon2id password hashing and 15-minute stateless JWT access tokens.
- Cryptographically random 64-char refresh tokens hashed with SHA-256 for database storage.
- Atomic token rotation with breach detection tripwire: replaying an expired/revoked refresh token immediately revokes all active sessions for that user.

### Milestone 2: Landing Page & Auth UI (`apps/client`)
- Anti-slop landing page adhering to `/taste-skill` and `/scroll-craft`.
- High-contrast split-screen authentication surfaces for Signup, Login, and Password Recovery.
- Telemetry proof strip, interactive GSAP-powered solver simulator, and touch targets $\ge 44\text{px}$.

### Milestone 3: Parameterized Solver Microservice (`apps/solver`)
- Google OR-Tools CP-SAT model dynamically parameterizing operating days, slot minutes, and break boundaries.
- No-straddle multi-hour invariant preventing 2-hour double lectures and laboratory sessions from bridging lunch or tea recesses.
- Minimal Unsatisfiable Subset (MUS) extractor providing plain-English explanations for infeasible constraint combinations.

### Milestone 4: Guided Onboarding Wizard (`apps/client`)
- 8-step self-service institutional onboarding wizard:
  1. Institution Profile & Academic Terminology
  2. Operating Time Matrix & Break Editor with live visual grid preview
  3. Departments, Programs & Bulk Cohort Generator
  4. Physical Venues & Specialized Labs
  5. Faculty Roster & Workload Caps
  6. Course Offerings & Curricular Allocation
  7. Dynamic HOD Rules (contiguous blocks, blackouts, quotas)
  8. Review, Live Feasibility Meter & Clash-Free Generation CTA
- Automatic draft recovery via `useWizardAutosave` hook surviving accidental browser tab closures.

### Milestone 5: Atomic CSV Ingestion & Pre-Solve Feasibility Engine
- Streaming CSV template downloads for Venues, Educators, Courses, Offerings, and Cohorts.
- In-browser table preview and atomic server-side processing rolling back changes if any row fails validation.
- Pre-Solve Feasibility Meter mathematically verifying cohort slot capacities, faculty workload limits, and specialized room supply.

### Milestone 6: Tenant-Aware Workspace & Multi-Class Exporter
- Workspace rewiring connecting live API queries to dynamic timetable matrices.
- Multi-version timetable switcher (Drafts vs Published) with email verification gating.
- High-resolution A4 landscape vector PDF wall chart generator (`pdfkit`) with dynamic row scaling and institutional letterheads.
- Master UTF-8 BOM CSV spreadsheet export compatible with Microsoft Excel.

### Milestone 7: Ephemeral Demo Sandbox & Disruption Engine
- `POST /api/demo/seed` provisioning an ephemeral demo tenant with random code `DEMO-AIT-XXXX`, 4 cohorts, 7 educators, 6 venues, 37 sessions, and 2-hour TTL auto-expiration.
- Autonomous faculty leave substitution engine selecting qualified replacements while preserving $\ge 97\%$ of existing schedules.
- Venue maintenance relocation engine rerouting sessions to vacant rooms of matching capacity and type.

### Milestone 8: Hardening, Containerization & Release
- Structured audit logging (`AuditLog` Mongoose model and `recordAuditLog` helper) wired into authentication, CSV import, solver execution, timetable publishing, disruption recovery, and rule creation.
- Request context middleware stamping every request with unique `X-Request-Id` and structured logs redacting credentials.
- Rate limiters protecting auth (`/api/auth/*`) and CSV ingestion (`/api/import/*`).
- 5MB in-memory file upload limit and prototype-pollution hardened CSV parsing.
- Production multi-stage Dockerfiles (`apps/server/Dockerfile`, `apps/client/Dockerfile`, `apps/client/nginx.conf`) and `docker-compose.prod.yml`.
- Database backup, restore, and tenant-isolated export documentation (`docs/operations/backup-restore.md`).

---

## 4. Verification Evidence & Test Summary

- **Total Test Suites**: 30 suites across monorepo packages.
- **Total Automated Tests**: 269 automated tests (100% green pass):
  - `apps/server`: 138 tests (Auth, Tenancy, IDOR, RBAC, Rate Limits, CSV Import, Academic CRUD, Feasibility, Solver Integration, Disruption, Demo Seed, Export, Audit Log, Health)
  - `apps/client`: 95 tests (Workspace Rewire, Demo Sandbox, Onboarding Wizard, Autosave, UI Components, Accessibility)
  - `apps/solver`: 13 tests (CP-SAT invariants, break handling, multi-hour bounds, health)
  - `packages/shared-types`: 23 schema tests
- **Zero Typecheck Errors**: `tsc --noEmit` cleanly passing across all packages.
- **Zero Lint Errors**: Flat ESLint configuration passing with 0 warnings.
- **Production Builds Verified**: Clean compilations across `shared-types`, `server`, and `client` Vite static bundle.
- **Container Configuration Verified**: `docker compose -f docker-compose.prod.yml config` validated without syntax warnings.
