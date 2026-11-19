# 01. Open Questions & Architectural Trade-Offs

**Status**: RATIFIED BY USER DECISION  
**Domain**: Multi-Tenant SaaS Academic Timetable Operating System (`ChronosAI v2`)  
**Methodology**: `/ask-matt` · `/grill-with-docs` · `/codebase-design` · `/karpathy-guidelines`  

This document inventories every critical architectural ambiguity and irreversible design choice for the ChronosAI v2 transformation. Each item outlines the concrete options, trade-offs, and our recommended default.

---

### Question 1: Multi-Tenancy Data Isolation Model
*How should tenant data be physically partitioned in MongoDB?*

- **Option A (Recommended Default) — Shared Database with Discriminator (`institutionId`) & Tenant-First Compound Indexes**:
  - All collections store an `institutionId` (ObjectId/UUID).
  - Every compound index starts with `{ institutionId: 1, ... }`.
  - Enforced via a central Mongoose plugin and repository layer that auto-injects `institutionId` from the authenticated JWT session into all queries and writes.
  - *Trade-offs*: Fast provisioning (instant signup with zero database connection pooling overhead); low operational complexity; highly cost-effective; requires rigorous automated IDOR test coverage to prevent leakage.
- **Option B — Database-Per-Tenant (`chronos_tenant_{id}`)**:
  - Each institution gets an isolated MongoDB database.
  - Connection switcher resolves tenant DB URI dynamically per request.
  - *Trade-offs*: Total physical data isolation; high connection overhead; slow signup provisioning; operational burden during schema migrations across hundreds of tenant databases.
- **Option C — Schema-Per-Tenant (PostgreSQL style)**:
  - Not native to MongoDB without separate collections per tenant (`tenantId_sessions`), which causes namespace explosion.
- **Recommendation**: **Option A**. With tenant-first compound indexes and automated Mongoose scoping middleware, Option A guarantees sub-millisecond queries, zero connection pool exhaustion, and seamless automated migrations.

---

### Question 2: Frontend Client Architecture & Routing Model
*How should the Public Landing, Auth, Onboarding Wizard, and Authenticated Workspace be structured on the frontend?*

- **Option A (Recommended Default) — Unified React 19 + Vite SPA with Route Guards in `apps/client`**:
  - Single React 19 application utilizing `react-router-dom` v7.
  - Routes: `/` (Public Landing), `/signup`, `/login`, `/onboarding/*` (Guarded Wizard), `/app/*` (Workspace Dashboard), `/app/settings/*` (Tenant Settings).
  - Code-split with `React.lazy()` / dynamic imports for high performance (Landing bundle independent from Workspace).
  - *Trade-offs*: Single build pipeline; shared Tailwind v4 design tokens and UI primitives; zero runtime synchronization issues; requires careful route guards to prevent flash of unauthorized content.
- **Option B — Multi-App Monorepo (Next.js/Astro for Landing + Vite for Workspace)**:
  - Separate landing app and workspace app deployed to different subdomains (`chronosai.com` vs `app.chronosai.com`).
  - *Trade-offs*: Heavier CI/CD footprint; duplicated dependencies; cookie domain sharing complexity on localhost development.
- **Recommendation**: **Option A**. Maintains the existing high-speed Vite 6 + Tailwind v4 build system, shares the soft architectural zinc design system tokens (`index.css`), and achieves `< 2.0s` LCP via dynamic route chunking.

---

### Question 3: Solver Orchestration & Asynchronous Job Model
*How should the Express API Gateway communicate with the Python CP-SAT Solver Worker?*

- **Option A (Recommended Default) — Asynchronous BullMQ + Redis Message Queue with WebSocket Telemetry**:
  - Express API pushes `SolveRequestPayload` to a BullMQ queue (`solver-queue`) tagged with `institutionId`.
  - Python worker picks up jobs, executes CP-SAT, and emits heartbeat/progress events (`queued` -> `solving` -> `optimal` / `infeasible`) to Redis PubSub.
  - Express WebSocket gateway relays live status to the client frontend.
  - *Trade-offs*: Handles 30s+ computational solves gracefully without HTTP gateway timeouts; isolates compute spikes; supports concurrency limits per tenant.
- **Option B — Synchronous HTTP REST Call (`POST /internal/solve`)**:
  - Express directly calls FastAPI worker endpoint and blocks until completion.
  - *Trade-offs*: Simpler to run locally without Redis; vulnerable to HTTP 504 timeouts on complex schedules; cannot report incremental search progress.
- **Option C — Hybrid Mode (Queue for Production, Direct HTTP Fallback for Local Dev)**:
  - Environment switch (`SOLVER_TRANSPORT=redis|http`).
- **Recommendation**: **Option A (with Option C local fallback capability)**. Long-running constraint optimization requires asynchronous decoupling to prevent HTTP connection starvation.

---

### Question 4: Multi-Slot Session Break Straddling Policy
*How must 2-hour or 3-hour practical lab sessions interact with configured institutional breaks (e.g., Lunch Recess after Slot 4)?*

- **Option A (Recommended Default) — Strict No-Straddle Boundary Invariant**:
  - The solver is mathematically forbidden from assigning a multi-slot session such that it spans across any break interval ($t \le \text{breakSlot} < t + \text{duration}$).
  - Example: If Lunch is after Slot 4, a 2-hour lab cannot start at Slot 4 (which would split into 1 hour before lunch and 1 hour after). It must start at Slot 3 (covering Slots 3 and 4) or Slot 5 (covering Slots 5 and 6).
  - *Trade-offs*: Mathematically clean; respects pedagogical lab continuity; strictly prevents student frustration.
- **Option B — Permissive Straddle with Soft Penalty**:
  - The solver can bridge across lunch if heavily constrained, but incurs an objective cost.
  - *Trade-offs*: Allows broken 2-hour labs where students have lunch between experiment halves; highly undesirable in academic institutions.
- **Recommendation**: **Option A**. Contiguous laboratory experiments must be unbroken.

---

### Question 5: Elective Basket Modeling & Student Concurrency
*How are Elective Baskets defined, scheduled, and validated?*

- **Option A (Recommended Default) — Synchronous Parallelism across Distinct Venues**:
  - An Elective Basket defines a set of elective courses (e.g., `CS-EL1: Cryptography`, `CS-EL2: Cloud Computing`, `CS-EL3: Quantum Info`) offered to the same cohort(s).
  - The solver enforces that all courses in the basket are scheduled at the **identical timeslot(s)** on the identical day, but in **distinct approved venues** with **distinct qualified educators**.
  - Cohort headcount is split evenly across basket courses for venue capacity checks.
  - *Trade-offs*: Guarantees zero scheduling clash for students choosing different electives; matches standard collegiate academic regulations.
- **Option B — Unsynchronized Elective Scheduling (Individual Student Choice Tracking)**:
  - Requires individual student enrollment tracking and solves individual student timetables.
  - *Trade-offs*: Multiplies solver decision variables by $1,000 \times$; turns institutional scheduling into a massive student-level registration solver outside the scope of semester master timetabling.
- **Recommendation**: **Option A**. Standard institutional practice schedules elective baskets in synchronized parallel blocks.

---

### Question 6: Student Group (Lab Batch) Partitioning Rules
*How are Student Groups (e.g., Section A partitioned into Batches A1 and A2) scheduled relative to core lectures?*

- **Option A (Recommended Default) — Subgroup Parallelism with Cohort-Level Lecture Exclusion**:
  - A cohort can be split into $K$ student groups (e.g. A1, A2).
  - Groups can either have lab simultaneously (Batch A1 in Lab 1, Batch A2 in Lab 2) or staggered across different slots.
  - Hard Invariant: A student group practical session can NEVER be scheduled at the same time as a whole-cohort core lecture.
  - *Trade-offs*: Highly realistic for university engineering departments; prevents students from being required in two places at once.
- **Option B — Fixed Group-Pair Locking**:
  - Groups must always run labs at the exact same hour in parallel labs.
  - *Trade-offs*: Infeasible if an institution has only 1 computer lab with 30 seats and 60 students.
- **Recommendation**: **Option A**. Flexible subgroup scheduling accommodates varying lab capacities while enforcing whole-cohort lecture exclusivity.

---

### Question 7: User Onboarding Friction vs Email Verification Gate
*When must a registering user verify their email address?*

- **Option A (Recommended Default) — Immediate Wizard Access with Publish-Time Verification Gate**:
  - Upon signup (`POST /api/auth/signup`), the institution and user are created in a single transaction, and an authentication session is issued immediately.
  - The user can complete the entire Onboarding Wizard (Steps 1–8) and run the solver.
  - An un-dismissible alert banner displays: *"Please verify your email address to publish schedules to faculty and students."*
  - Final "Publish Timetable" and external notifications are gated behind `emailVerified === true`.
  - *Trade-offs*: Zero drop-off friction during setup; administrators can evaluate the product and generate timetables immediately; preserves security at publication boundaries.
- **Option B — Upfront Hard Gate (Block Wizard until Verified)**:
  - User cannot proceed past `/signup` until clicking an email verification link.
  - *Trade-offs*: Heavy signup drop-off; email delivery delays stall onboarding.
- **Recommendation**: **Option A**. Maximizes conversion and immediate user value while securing external communication channels.

---

### Question 8: Wizard Autosave & State Recovery Strategy
*How should in-progress wizard data be persisted across browser closures?*

- **Option A (Recommended Default) — Debounced Server-Side Autosave with Offline Client Cache**:
  - Client state managed via React Hook Form / Zustand.
  - As the user edits fields or tables, changes are debounced (800ms) to `PATCH /api/onboarding/step/:stepIndex`.
  - Server persists the step draft in MongoDB under `institution.onboarding.draftData`.
  - `localStorage` holds an immediate client-side snapshot to recover uncommitted edits if network drops.
  - Window `beforeunload` listener warns if an unsaved network request is in flight.
  - *Trade-offs*: Bulletproof resumption across devices and tab closures; zero data loss; minimal server write load.
- **Option B — Explicit "Save & Continue" Only (No Autosave)**:
  - Only saves when the user clicks the "Next" button.
  - *Trade-offs*: Accidental tab closure or crash on Step 6 (Course Offerings) loses 20 minutes of data entry.
- **Recommendation**: **Option A**. Autosave is non-negotiable for multi-step institutional data entry.

---

### Question 9: Multi-Terminology UI Adaptation Layer
*How should institution-specific terminology ("Teacher" vs "Faculty" vs "Educator"; "Section" vs "Cohort") be handled in code?*

- **Option A (Recommended Default) — Canonical Core Domain with Client-Side Display Dictionary**:
  - The database schemas, TypeScript DTOs, API contracts, solver variables, and backend logs strictly use canonical domain terms from `GLOSSARY.md` (`Educator`, `Cohort`, `Venue`, `Session`, `Conflict`).
  - The `Institution` model stores a `terminology` map: `{ educator: "Faculty", cohort: "Section", venue: "Classroom" }`.
  - The client provides a `useTerminology()` hook (e.g. `const { t } = useTerminology(); t('educator') -> "Faculty"`).
  - *Trade-offs*: Preserves clean, maintainable, unpolluted codebase architecture while giving each university a customized white-label vocabulary.
- **Option B — Dynamic Database Key Renaming**:
  - Renaming DB fields based on user choice.
  - *Trade-offs*: Catastrophic architectural degradation; breaks typed schemas and index integrity.
- **Recommendation**: **Option A**. Deep module interfaces must remain immutable; translation happens exclusively at the display boundary.

---

### Question 10: "Load Demo Institution" Sandbox Mechanism
*How should evaluators or prospective universities experience the platform with pre-populated data?*

- **Option A (Recommended Default) — Ephemeral Demo Tenant Seed Button on Landing & Auth Pages**:
  - On the landing page or signup screen, a button labeled **"Explore Demo University"** triggers `POST /api/demo/seed`.
  - Express creates a sandbox institution (`Apex Institute of Technology - Demo [UUID]`) seeded with the verified CSE/ECE/AIML baseline dataset, creates an ephemeral `ADMIN` session, and redirects directly to `/app` (or `/onboarding/review`).
  - Background cron cleans up demo tenants inactive for $> 2\text{ hours}$.
  - *Trade-offs*: Instant, zero-friction hands-on evaluation for deans and evaluators; preserves strict multi-tenancy rules without polluting production data.
- **Option B — Read-Only Shared Demo Account**:
  - Hardcoded shared credentials (`demo@chronosai.com` / `demo1234`).
  - *Trade-offs*: Simultaneous evaluators overwrite each other's rules and schedules; security vulnerability.
- **Recommendation**: **Option A**. Ephemeral sandbox provides isolated, fully interactive exploration.

---

### Summary of Recommended Defaults

| # | Topic | Recommended Default | Decision Driver |
|---|---|---|---|
| **1** | Multi-Tenancy | Shared DB + `institutionId` compound index | Speed, zero connection pooling exhaustion, instant tenant provisioning. |
| **2** | Client Architecture | Unified React 19 + Vite SPA with route guards | Preserves design tokens, zero build fragmentation, dynamic chunking. |
| **3** | Solver Transport | BullMQ + Redis Queue with WebSocket | Prevents HTTP socket timeouts, supports queue concurrency & progress streaming. |
| **4** | Break Handling | Strict no-straddle boundary invariant | Lab experiment pedagogical continuity; zero fragmented practical sessions. |
| **5** | Elective Baskets | Synchronized parallel timeslots across venues | Standard collegiate regulation; prevents student scheduling collisions. |
| **6** | Student Groups | Subgroup parallelism with lecture exclusion | Practical lab capacity optimization without cohort lecture conflicts. |
| **7** | Email Verification | Immediate wizard access; publish gate | High onboarding conversion; secure external distribution. |
| **8** | Autosave Strategy | Debounced server PATCH (800ms) + client cache | Absolute zero data loss during high-volume academic entry. |
| **9** | Terminology | Strict canonical code; dynamic display hook | Preserves codebase integrity per `GLOSSARY.md`; custom white-label UI. |
| **10**| Demo Sandbox | Ephemeral tenant creation with 2-hr auto-purge | Frictionless sales & evaluation experience with full tenancy isolation. |
