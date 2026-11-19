# 09. Phased Task Breakdown & Acceptance Test Matrix

**Status**: SPECIFICATION  
**Methodology**: Phased Tracer Bullets · `/tdd` · `/codebase-design` · `/karpathy-guidelines`  
**Estimation Scale**: Small ($S \le 2\text{h}$), Medium ($M \le 4\text{h}$), Large ($L \le 8\text{h}$)  

---

## 1. Traceability Matrix: Acceptance Criteria to Milestones

| Acceptance Criterion (§8) | Primary Milestone | Verification Task | Test Strategy |
|---|---|---|---|
| **AC-1: End-to-End Self-Service** (Zero seed files required) | Milestone 5 & 6 | TASK-508 & TASK-601 | Playwright E2E: Landing $\to$ Signup $\to$ Wizard $\to$ Solve $\to$ PDF Export |
| **AC-2: Multi-Tenancy Invariant** (Different grids, zero leakage) | Milestone 2 & 3 | TASK-202 & TASK-302 | Automated IDOR & Side-by-Side Invariant Solver Test |
| **AC-3: Wizard State Resumption** (Tab close recovery) | Milestone 5 | TASK-502 | Unit & Browser Test: Simulate tab closure and assert field restoration |
| **AC-4: Row-Level CSV Error Handling** (Zero corrupt writes) | Milestone 5 | TASK-504 | Integration Test: Upload CSV with invalid row 14, assert rollback & report |
| **AC-5: Pre-Solve Feasibility Meter** (Catches deficits early) | Milestone 5 | TASK-506 | Unit Test: Inject 38 hours into 35-slot week, assert blocked "Next" |
| **AC-6: Parameterized Invariants** (Educator, venue, cohort, lab) | Milestone 3 | TASK-301 | Invariant Test Runner: 10,000 synthetic slots across dynamic configurations |
| **AC-7: Lighthouse $\ge 90$ & A11y** (WCAG AA, keyboard nav) | Milestone 4 | TASK-403 | Automated Lighthouse Audit & Chrome DevTools A11y Matrix |
| **AC-8: Security & Penetration** (IDOR, token rotation, rate limits)| Milestone 2 & 8 | TASK-203 & TASK-801 | Auth Security Suite: Token reuse tripwire, expired token rejection |
| **AC-9: Mobile Usability** (375px responsive end-to-end) | Milestone 4, 5, 6 | TASK-404 & TASK-602 | Viewport Test (375px): Tap target checks, Day Stream mode, bottom sheets |

---

## 2. Ordered Milestones & Task Catalog

### Milestone 1: Monorepo & Shared Types Foundation (`packages/shared-types`)
Establishes the typed domain contract shared by Express server, React client, and Python worker.

- **TASK-101: Shared DTO & Zod Validation Schemas**
  - *Size*: $M$
  - *Dependencies*: None
  - *Scope*: Define Zod schemas and TypeScript interfaces for `Institution`, `TimeConfig`, `User`, `Venue`, `Educator`, `Course`, `Offering`, `HODRule`, `SolveRequestPayload`.
  - *Test*: Schema validation unit tests asserting rejection of negative capacities, illegal breaks, and malformed emails.
  - *DoD*: `npm test` passes in `packages/shared-types` with 100% coverage.

---

### Milestone 2: Multi-Tenant Database & Auth Engine (`apps/server`)
Implements secure tenancy isolation, Argon2id authentication, and session cookie lifecycle.

- **TASK-201: Tenant-Scoping Mongoose Plugin & Repository Seam**
  - *Size*: $M$
  - *Dependencies*: TASK-101
  - *Scope*: Implement `tenantScopingPlugin` injecting `institutionId` via `AsyncLocalStorage`. Add tenant-first compound indexes.
  - *Test*: Attempting to execute `Session.find({})` automatically injects active tenant filter.
  - *DoD*: Automated test confirms zero queries execute without tenant filter when tenant context is active.

- **TASK-202: Cross-Tenant IDOR Integration Test Suite**
  - *Size*: $S$
  - *Dependencies*: TASK-201
  - *Scope*: Create Tenant A and Tenant B. Attempt to fetch, mutate, or delete Tenant B's data using Tenant A's token.
  - *Test*: Asserts `404 Not Found` or `403 Forbidden` across all routes.
  - *DoD*: 100% pass on cross-tenant IDOR attack scenarios.

- **TASK-203: Authentication, Argon2id & Rotating Session Cookies**
  - *Size*: $L$
  - *Dependencies*: TASK-201
  - *Scope*: Implement `/api/auth/signup`, `/login`, `/refresh`, `/logout`, `/forgot-password`, `/reset-password`. Set `httpOnly` secure cookies. Implement token reuse tripwire.
  - *Test*: Test valid login, token refresh, expired access token transparent refresh, and reuse detection of revoked token.
  - *DoD*: Clean auth flow with zero token storage in `localStorage`.

---

### Milestone 3: Parameterized Solver Microservice (`apps/solver`)
Refactors the Google OR-Tools CP-SAT engine to receive dynamic time configurations and advanced constraints.

- **TASK-301: Parameterized Model Builder & Break Handling**
  - *Size*: $L$
  - *Dependencies*: TASK-101
  - *Scope*: Refactor Python model to read dynamic days, slots per day, and break boundaries. Implement no-straddle multi-hour invariant.
  - *Test*: Solver invariant tests verifying zero sessions in break slots and zero 2-hour labs straddling lunch.
  - *DoD*: Solver runs against 4-day, 5-day, and 6-day grids with arbitrary breaks.

- **TASK-302: Elective Baskets & Student Groups Invariants**
  - *Size*: $L$
  - *Dependencies*: TASK-301
  - *Scope*: Add synchronous timeslot constraint for elective basket offerings. Add subgroup lab scheduling with whole-cohort core lecture exclusion.
  - *Test*: Assert all courses in an elective basket share identical timeslots across distinct rooms; assert Batch A1 lab never overlaps whole-cohort lecture.
  - *DoD*: All elective and subgroup tests pass.

- **TASK-303: Minimal Unsatisfiable Subset (MUS) Extractor**
  - *Size*: $M$
  - *Dependencies*: TASK-301
  - *Scope*: Wrap dynamic rules in Boolean assumption literals. On `INFEASIBLE`, extract conflicting rule core and format plain-English explanation.
  - *Test*: Inject 20 hours into an educator capped at 10 hours; assert solver returns `INFEASIBLE` with the exact conflicting rule IDs.
  - *DoD*: Meaningful diagnostic output returned within 300ms.

- **TASK-304: BullMQ Redis Task Consumer & PubSub Telemetry**
  - *Size*: $M$
  - *Dependencies*: TASK-301
  - *Scope*: Worker subscribes to Redis queue, processes jobs, and publishes progress events (`QUEUED` $\to$ `SOLVING` $\to$ `OPTIMAL`).
  - *Test*: End-to-end queue submission and event capture test.
  - *DoD*: Worker processes jobs asynchronously without blocking Express HTTP gateway.

---

### Milestone 4: Landing Page & Auth Screens (`apps/client`)
Builds the public-facing conversion surfaces adhering to `/taste-skill` and `/scroll-craft`.

- **TASK-401: Public Landing Page Assembly**
  - *Size*: $L$
  - *Dependencies*: TASK-101
  - *Scope*: Build Hero, Proof strip, How it works, Constraint showcase, Disruption recovery, Export section, FAQ, and Footer.
  - *Test*: Verify DOM structure, copy integrity, and zero em-dash usage.
  - *DoD*: Landing page matches `06-landing-design-plan.md` wireframe.

- **TASK-402: Hero Live Mini-Grid Solver Simulation**
  - *Size*: $M$
  - *Dependencies*: TASK-401
  - *Scope*: Real DOM $3 \times 3$ grid with GSAP timeline resolving a red double-booking clash into green verified state.
  - *Test*: Visual inspection in browser; zero layout shift; pauses on `prefers-reduced-motion`.
  - *DoD*: Fluid, hardware-accelerated signature interaction.

- **TASK-403: Auth Screens (Signup, Login, Forgot Password)**
  - *Size*: $M$
  - *Dependencies*: TASK-203
  - *Scope*: Split layout auth screens, inline Zod validation, show/hide password, loading states, and redirect guards.
  - *Test*: Form validation tests, keyboard tab traversal, and successful cookie generation.
  - *DoD*: Pixel-perfect auth flow with high-contrast architectural styling.

- **TASK-404: Mobile Motion & Lighthouse Audit Pass**
  - *Size*: $M$
  - *Dependencies*: TASK-401, TASK-403
  - *Scope*: Verify 375px viewport ergonomics, 44px tap targets, and run Lighthouse.
  - *Test*: Lighthouse score $\ge 90$ across Performance, Accessibility, and Best Practices.
  - *DoD*: WCAG AA contrast compliance verified.

---

### Milestone 5: Onboarding Wizard & CSV Ingestion (`apps/client`)
Implements the 8-step setup engine with debounced autosave and live feasibility checks.

- **TASK-501: Wizard Stepper Shell & Dynamic Route Guards**
  - *Size*: $M$
  - *Dependencies*: TASK-203
  - *Scope*: Layout with progress bar, Back/Next controls, "Save & exit" button, and route guards redirecting to the latest unfinished step.
  - *Test*: Attempting to access `/onboarding/step-6` with `status: 'step_2'` redirects to `/onboarding/step-2`.
  - *DoD*: Robust stepper shell with zero route circumvention.

- **TASK-502: Debounced Autosave & Offline LocalStorage Cache**
  - *Size*: $M$
  - *Dependencies*: TASK-501
  - *Scope*: 800ms debounce hook triggering `PATCH /api/onboarding/step/:index` with localStorage fallback and `beforeunload` warning.
  - *Test*: Simulate typing, assert PATCH request fires 800ms after final keystroke; simulate tab close and reopen to verify state restoration.
  - *DoD*: Zero data loss on abrupt browser closure.

- **TASK-503: Wizard Steps 1–5 Implementation**
  - *Size*: $L$
  - *Dependencies*: TASK-501
  - *Scope*: Implement Profile (1), Time Structure with live matrix preview (2), Departments/Cohorts with bulk generator (3), Venues (4), and Educators (5).
  - *Test*: Form submission and validation tests per step.
  - *DoD*: Steps 1–5 save valid tenant data to MongoDB.

- **TASK-504: CSV / Excel Batch Ingestion Engine**
  - *Size*: $L$
  - *Dependencies*: TASK-503
  - *Scope*: In-browser preview, template downloads, and server-side atomic upload for Venues, Educators, and Offerings with row-level error reporting.
  - *Test*: Uploading a CSV with an invalid row rollback asserts database untouched and reports exact row number.
  - *DoD*: Transactional batch ingestion working smoothly.

- **TASK-505: Wizard Step 6: Course Offerings & Curricular Allocation**
  - *Size*: $L$
  - *Dependencies*: TASK-503
  - *Scope*: Offering builder (Cohort $\times$ Course $\times$ Educator $\times$ Venue Type), duration steppers, elective basket tagging, and student group assignment.
  - *Test*: Creating single and multi-slot offerings with validation against configured breaks.
  - *DoD*: Offerings accurately persist in MongoDB.

- **TASK-506: Live Feasibility Meter Integration**
  - *Size*: $M$
  - *Dependencies*: TASK-505
  - *Scope*: Mathematical calculation of cohort slot capacity, educator workload limits, and specialized venue demand.
  - *Test*: Over-allocating cohort courses displays red warning bar and blocks "Next" button.
  - *DoD*: Instant pre-solve validation catching 100% of arithmetic oversubscriptions.

- **TASK-507: Wizard Step 7: HOD Rule Assistant & Optimization Sliders**
  - *Size*: $M$
  - *Dependencies*: TASK-505
  - *Scope*: Pre-built rule toggles (contiguous blocks, blackouts, quotas) and soft constraint weight sliders.
  - *Test*: Activating a rule correctly appends constraint to tenant rule set.
  - *DoD*: Dynamic rules properly formatted for solver ingestion.

- **TASK-508: Wizard Step 8: Review, Solve Stream & Ratification**
  - *Size*: $L$
  - *Dependencies*: TASK-304, TASK-506
  - *Scope*: Entity summary cards, "Generate Clash-Free Timetable" CTA, live WebSocket status stream modal, and MUS explanation rendering.
  - *Test*: Full end-to-end solve triggering from wizard; verifies transition to `onboarding.status = 'complete'`.
  - *DoD*: User lands seamlessly in Workspace upon successful solve.

---

### Milestone 6: Tenant-Aware Workspace Integration (`apps/client`)
Rewires existing workspace components to dynamic tenant API data.

- **TASK-601: Dynamic API Data Fetching & Query Invalidation**
  - *Size*: $L$
  - *Dependencies*: TASK-508
  - *Scope*: Replace `initialTimetableData.ts` with React Query hooks fetching `/api/timetables/active`, `/api/institution`, and `/api/cohorts`.
  - *Test*: Assert all cards in Navbar, TelemetryHUD, and TimetableGrid render tenant's dynamic data.
  - *DoD*: Zero hardcoded CSE/ECE strings in production mode.

- **TASK-602: Dynamic Grid Adaptation for Custom Days & Breaks**
  - *Size*: $M$
  - *Dependencies*: TASK-601
  - *Scope*: `TimetableGrid` renders dynamic day columns (Mon–Sat) and places lunch/tea break dividers exactly at configured periods.
  - *Test*: Verify 6-day institutional grid renders 6 columns; verify lunch divider sits after configured period.
  - *DoD*: Flawless matrix rendering across diverse academic structures.

- **TASK-603: Multi-Version Timetable Switcher & Publishing**
  - *Size*: $M$
  - *Dependencies*: TASK-601
  - *Scope*: Version dropdown (Draft 1, Draft 2, Published), "Promote to Published" action gated by email verification.
  - *Test*: Switching versions updates matrix view; publishing updates official status.
  - *DoD*: Full timetable version lifecycle supported.

- **TASK-604: Settings Area (`/app/settings/*`)**
  - *Size*: $L$
  - *Dependencies*: TASK-601
  - *Scope*: Post-onboarding configuration management: Edit institution profile, manage venues, educators, courses, terminology, and invite users by email.
  - *Test*: Updating educator max hours saves to database and reflects in subsequent solves.
  - *DoD*: Complete administrative self-management.

---

### Milestone 7: Ephemeral Demo Sandbox & Seed Pipeline
- **TASK-701: Ephemeral Sandbox Tenant Seeder**
  - *Size*: $M$
  - *Dependencies*: TASK-601
  - *Scope*: Endpoint `POST /api/demo/seed` creates a sandbox tenant seeded with verified CSE/ECE baseline, auto-authenticates session, and redirects to `/app`. Add 2-hour TTL cron cleanup.
  - *Test*: Clicking "Explore live demo" loads instant clash-free workspace with zero user registration required.
  - *DoD*: Safe, isolated, frictionless demonstration environment.

---

### Milestone 8: Hardening, Rate Limiting & Documentation
- **TASK-801: Production Hardening, Rate Limiting & Helmet**
  - *Size*: $M$
  - *Dependencies*: TASK-604
  - *Scope*: Configure `express-rate-limit` per IP/tenant, `helmet` security headers, strict CORS, and `.env.example` validation failing startup if secrets are missing.
  - *Test*: Assert rate limiter triggers `429 Too Many Requests` on flood; assert server refuses to start without `JWT_SECRET`.
  - *DoD*: Production-hardened API gateway.

- **TASK-802: Documentation Alignment & Spec PDF Recompilation**
  - *Size*: $S$
  - *Dependencies*: All
  - *Scope*: Remove hardcoded secrets from `build.md`; align roadmap in `specification.html` to MERN stack; re-compile official PDF.
  - *Test*: Verify `build.md` has no plaintext secrets; verify recompiled PDF matches MERN architecture.
  - *DoD*: 100% aligned, publication-ready engineering documentation.
