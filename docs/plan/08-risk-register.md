# 08. Risk Register & Mitigation Strategies

**Status**: SPECIFICATION  
**Scope**: Multi-Tenant SaaS Security, Reliability, Performance, and Operational Risks  

---

## 1. Summary Risk Matrix

| Risk ID | Category | Risk Description | Severity | Likelihood | Impact |
|:---:|:---|:---|:---:|:---:|:---:|
| **SEC-01** | Security | Cross-Tenant Data Leakage (IDOR on API routes) | Critical | Low | Severe |
| **SEC-02** | Security | Refresh Token Hijacking & Replay Attacks | High | Low | Moderate |
| **PERF-01**| Performance| CP-SAT Combinatorial Explosion & Solver Timeout | High | Medium | Moderate |
| **DATA-01**| Data Quality | Corrupted CSV Ingestion & Partial State Writes | Medium | High | Moderate |
| **UX-01**  | User Experience| Infeasible Schedule Deadlock (Frustrated Deans) | High | Medium | High |
| **ARCH-01**| Architecture | Scope Creep (Slipping into General SIS / ERP) | Medium | High | Moderate |
| **MOB-01** | Mobile / UX | Matrix Table Overflow on 375px Mobile Viewports | Medium | Medium | Low |
| **DOS-01** | Operations | Solver Queue Starvation / Denial of Service | High | Low | Moderate |
| **DATA-02**| Reliability | Unsaved Data Loss During Wizard Navigation | Medium | High | Moderate |
| **CONF-01**| Operational | Invalid Break Interval Definitions Straddling Days | Medium | Low | Low |

---

## 2. Exhaustive Risk Analysis & Mitigation Protocols

### SEC-01: Cross-Tenant Data Leakage (Insecure Direct Object Reference)
- **Threat Vector**: A malicious user or compromised account belonging to University A requests `/api/timetables/673f...` belonging to University B.
- **Root Cause**: Controller omitting `{ institutionId: req.user.institutionId }` in a Mongoose query.
- **Mitigations**:
  1. *Layer 1 - Mongoose Repository Plugin*: Global pre-hook automatically injects `{ institutionId: AsyncLocalStorage.get('tenantId') }` into every find, update, and delete query.
  2. *Layer 2 - Compound Index Scoping*: All documents are indexed by `institutionId` first. Queries without an institutionId fail database optimization.
  3. *Layer 3 - Automated IDOR Test Suite*: Pre-commit integration test creates two tenants (Tenant A and Tenant B) and asserts that Tenant A's tokens receive `404 Not Found` or `403 Forbidden` across 100% of API endpoints when requesting Tenant B's entity IDs.

---

### SEC-02: Refresh Token Hijacking & Replay Attacks
- **Threat Vector**: Stolen long-lived refresh token used to generate unauthorized access tokens.
- **Mitigations**:
  1. *httpOnly Secure Cookie*: Refresh token is never exposed to client-side JavaScript (`document.cookie` cannot read it). Path is locked strictly to `/api/auth/refresh`.
  2. *Cryptographic Hashing*: Plain tokens are never stored in the database; only SHA-256 hashes are persisted.
  3. *Automatic Rotation & Reuse Detection*: Every refresh call revokes the presented token and issues a new pair. If an already-revoked token is submitted, the server flags an active compromise and revokes **all** active refresh tokens for that user immediately.

---

### PERF-01: CP-SAT Combinatorial Explosion & Solver Timeouts
- **Threat Vector**: Extremely tight constraints (e.g. 100 cohorts, 500 courses, scarce labs) causing the Boolean satisfiability solver to explore an exponential search tree, exceeding the 30-second time budget.
- **Mitigations**:
  1. *Pre-Solve Feasibility Meter*: Catches obvious supply/demand deficits before invoking the solver.
  2. *Deterministic Solver Timeout*: Python worker initializes CP-SAT solver with `solver.parameters.max_time_in_seconds = 30.0`.
  3. *Graceful Sub-Optimality*: If the time limit is reached, CP-SAT returns the best feasible solution found so far with the reported optimality gap (e.g. `gap: 2.1%`).
  4. *Tenant Queue Concurrency Limit*: BullMQ limits each tenant to 1 concurrent solve job to prevent CPU hogging.

---

### DATA-01: Corrupted CSV Ingestion & Partial State Writes
- **Threat Vector**: User uploads a 500-row CSV where row 245 has an invalid capacity or missing educator code. If the server writes rows 1–244 before failing, the database is left in a corrupted partial state.
- **Mitigations**:
  1. *Two-Phase Validation*: Express parses and validates 100% of rows in-memory via Zod before touching the database.
  2. *Atomic Transaction*: Database writes execute inside a MongoDB multi-document transaction (`session.withTransaction()`). Any error rolls back all changes.
  3. *Row-by-Row Error Manifest*: Instead of a generic error, the API returns a structured report listing the exact row numbers, column headers, and validation reasons.

---

### UX-01: Infeasible Schedule Deadlock
- **Threat Vector**: An administrator creates a set of conflicting rules that cannot be satisfied. If the system only displays "Solving failed", the administrator cannot diagnose the issue and abandons the platform.
- **Mitigations**:
  1. *Minimal Unsatisfiable Subset (MUS) Extractor*: When the solver returns `INFEASIBLE`, it isolates the mathematical conflict core using SAT assumption literals.
  2. *Plain-English Explanations*: The worker translates rule IDs to natural language (e.g. *"Prof. Sharma cannot deliver 16 hours because her weekly workload cap is set to 14"*).
  3. *Direct Remediation Links*: The error alert renders a deep link returning the administrator directly to the specific wizard step to adjust the offending constraint.

---

### ARCH-01: Scope Creep (Slipping into General SIS / ERP)
- **Threat Vector**: Expanding ChronosAI into student gradebooks, fee payments, attendance tracking, and admissions, which degrades the core timetable optimization focus.
- **Mitigations**:
  1. *Strict Domain Seam*: ChronosAI is strictly an **Autonomous Timetable Operating System & Disruption Manager**.
  2. *Export-First Integration*: Student and faculty data are imported via lightweight CSV/Excel; completed timetables are exported via vector PDF wall charts, Excel spreadsheets, and REST/JSON APIs for existing SIS consumption.

---

### MOB-01: Matrix Table Overflow on 375px Mobile Viewports
- **Threat Vector**: An 8-period $\times$ 6-day timetable matrix is unreadable on a 375px smartphone screen, causing horizontal disorientation.
- **Mitigations**:
  1. *Dual Mobile View Modes*: Handheld devices ($< 768\text{px}$) default to the **Day Stream** view (vertical cards grouped by weekday) with OriginKit segmented day pills (`MON`, `TUE`, `WED`, `THU`, `FRI`).
  2. *Scrollable Matrix Fallback*: Users can toggle to Full Matrix, which renders a horizontal scroll container with sticky left timeslot headers and touch scroll momentum.
  3. *Touch Target Invariant*: All interactive elements maintain $\ge 44 \times 44\text{px}$ touch targets.

---

### DOS-01: Solver Queue Starvation & Rate Limiting
- **Threat Vector**: A malicious tenant submits hundreds of solve requests per minute, exhausting Redis memory and starving worker threads.
- **Mitigations**:
  1. *Tenant-Scoped Rate Limiting*: Express limits `POST /api/timetables/solve` to 5 submissions per 10 minutes per tenant.
  2. *BullMQ Job Deduplication*: If a solve job is already `QUEUED` or `ACTIVE` for an institution, subsequent solve requests are rejected with `409 Conflict`.
  3. *Isolated Worker Process Pools*: Solver workers run in dedicated sandboxed containers with CPU and memory limits.

---

### DATA-02: Unsaved Data Loss During Wizard Navigation
- **Threat Vector**: A user filling out Step 6 (Course Offerings) accidentally closes the browser tab or loses internet connectivity, losing 20 minutes of work.
- **Mitigations**:
  1. *Debounced Server Autosave*: Input modifications are debounced (800ms) to `PATCH /api/onboarding/step/:stepIndex`.
  2. *Local Storage Cache*: Uncommitted field values are saved to `localStorage` immediately (0ms).
  3. *Unload Protection*: `window.addEventListener('beforeunload')` triggers a native confirmation dialog if an autosave request is in flight.

---

### CONF-01: Invalid Break Interval Definitions Straddling Days
- **Threat Vector**: User configures a break that starts beyond the number of available slots per day (e.g. Break after Slot 10 when slotsPerDay is 7).
- **Mitigations**:
  1. *Zod Cross-Field Refinement*: Step 2 validation asserts $\forall b \in \text{breaks}: 1 \le b.\text{afterSlot} < \text{slotsPerDay}$.
  2. *Reactive Visual Preview*: The mini-grid preview highlights invalid configurations in real time, preventing progression to Step 3.
