# ChronosAI Backend Audit Plan & Methodological Directive

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Target Repository**: `ChronosAI` (Branch: `feat/multi-tenant-v2`)  
**Monorepo Components Audited**:
- `apps/server` (Node.js 24 + Express + Mongoose + TypeScript)
- `apps/solver` (Python 3.14 + OR-Tools 9.11 + FastAPI)
- `packages/shared-types` (TypeScript shared schemas, enums, DTOs)
- Infrastructure configs: `docker-compose.yml`, `docker-compose.prod.yml`, Dockerfiles, package.json scripts

---

## 1. Audit Principles & Rules of Engagement

1. **Strictly Audit Only**:
   - Zero production source code modifications allowed during the audit phase.
   - All probes, benchmarks, and invariant fuzzers were executed in isolated runs and scripts, with outputs persisted to `docs/audit/backend/evidence/`.
   - Temporary scripts in `audit-tmp/` have been permanently archived to `docs/audit/backend/evidence/` and purged from root.
2. **Empirical Evidence Required**:
   - Every finding, defect, security vulnerability, and performance bottleneck must cite exact file paths, line numbers, code snippets, or reproduction commands.
   - No assumptions or speculative claims without concrete verification.
3. **Dual-Axis Code Review**:
   - Conformance to functional specifications (academic timetabling invariants, multi-tenant scoping, HOD compilation, disruption repair).
   - Conformance to high-craft production engineering standards (fail-fast lifecycle, memory bounds, database indexing, zero-trust security).

---

## 2. Five Core Audit Pillars

| Pillar | Focus Scope | Key Verification Probes Executed |
| :--- | :--- | :--- |
| **1. Working** | Process lifecycle, boot order, graceful shutdown, environment fail-fast, build & test integrity. | Monorepo typecheck, lint, Vitest unit suite (145 tests × 3 consecutive runs), Python unittest (13 tests), environment fail-fast validation (`probe_env_failfast.ts`). |
| **2. Functionality** | Domain invariants, solver correctness, minimal unsatisfiable subset (MUS) explanations, disruption engine, HOD rule compiler. | 220-instance randomized fuzzing suite (`fuzz_runner.py` asserting all 9 domain invariants with `solver_validator.py`), multi-worker determinism verification (`test_determinism.py`). |
| **3. Optimization** | Database indexing, query planning, memory footprint, solver scaling bottlenecks, API latency. | MongoDB explain probe across 11 query patterns (`probe_mongo_explain.ts`), solver scalability benchmarks across 50, 200, 450, and 800+ sessions (`benchmark_solver.py`), API runtime latency profiling (`probe_api_runtime.ts`). |
| **4. Security** | Multi-tenant isolation (IDOR/BOLA), authentication & session lifecycle, credential & secret management, injection vectors, mass-assignment. | Multi-tenant middleware analysis, Argon2id & JWT lifecycle, token cookie path mismatch, git history secret scan, `npm audit` dependency vulnerabilities, CSV export formula injection. |
| **5. Production Readiness**| Container security, orchestration, logging, health check probes, observability, backup/recovery, rate limiting. | Docker Compose inspection, root container user analysis, missing queue/worker architecture, error handling uniformity, signal handling. |

---

## 3. The 8 Architecture Questions & Recommended Defaults (`/ask-matt`)

To guide post-audit decision-making, the following 8 strategic questions address latent architectural tensions discovered during the audit:

### Q1: Synchronous HTTP vs. Asynchronous Job Queue for Solver Execution
- **Current State**: `apps/server` directly calls Python `POST /solve` over synchronous HTTP via Axios (`timeout: 60_000ms`). Redis is configured in `docker-compose` and `env.ts` but has zero consumers or producers (BullMQ is absent).
- **Options**:
  - *Option A (Keep Sync)*: Retain HTTP `POST /solve`, tune timeouts.
  - *Option B (Recommended - BullMQ / Redis Task Queue)*: Introduce BullMQ in `apps/server` and a worker process. API returns `202 Accepted` with a job ID; client polls or receives status via SSE/WebSocket.
- **Rationale**: Solver runs for instances $\ge 200$ sessions take 30+ seconds. Synchronous HTTP ties up Express event loop socket descriptors, risks reverse proxy timeouts (Cloudflare 100s, Nginx default 60s), and fails catastrophically under concurrent department solves.

### Q2: WebSocket / Real-time Notification Architecture
- **Current State**: Frontend has hooks anticipating real-time solve progress, but `apps/server` has no WebSocket or Server-Sent Events (SSE) server implemented.
- **Options**:
  - *Option A (Short Polling)*: Client polls `GET /api/timetables/:id` every 2s.
  - *Option B (Recommended - Server-Sent Events / SSE)*: Express SSE endpoint (`GET /api/solver/jobs/:id/events`) streaming solver milestones (Phase 1 feasibility, Phase 2 optimization, MUS conflict analysis).
- **Rationale**: SSE is lightweight, unidirectional, requires zero complex WebSocket connection state management or sticky sessions across horizontal replicas, and fits HTTP/2 natively.

### Q3: LLM / Gemini Integration Stance
- **Current State**: `GEMINI_API_KEY` is defined in `.env.example`, but zero Gemini SDK imports or API calls exist anywhere in `apps/server` or `apps/solver`.
- **Options**:
  - *Option A (Recommended - Remove Phantom Config)*: Remove `GEMINI_API_KEY` from `.env.example` and `env.ts` until an actual LLM feature (e.g. natural language HOD rule authoring) is scheduled.
  - *Option B (Implement Rule Assistant)*: Build an LLM endpoint converting plain English policies ("Dr. Jane needs Thursday afternoons free") into JSON HOD AST rules.
- **Rationale**: Eliminates dead configuration drift.

### Q4: Email / Password Reset Service Implementation
- **Current State**: `authController.forgotPassword` generates a reset token and returns it directly in the API JSON response (`debugResetToken: token`) if `NODE_ENV !== 'production'`. In production, it logs to console and returns a generic message; no email is ever dispatched because `nodemailer` or SendGrid/SES is not installed.
- **Options**:
  - *Option A (Recommended - Pluggable Mailer Interface)*: Implement `IMailService` with a `NodemailerAdapter` (SMTP / Resend) and a `ConsoleLogAdapter` for test environments.
  - *Option B (Magic Link Only)*: Rely on external auth provider (Auth0/Clerk).
- **Rationale**: Production readiness requires real password recovery.

### Q5: Hard Deletions vs. Soft Deletions / Referential Integrity
- **Current State**: Deleting a `Department`, `Educator`, `Cohort`, or `Venue` performs a direct Mongoose `deleteOne()` without checking whether courses, offerings, or timetables reference that entity ID.
- **Options**:
  - *Option A (Cascade Hard Delete)*: Recursively delete all offerings and sessions referencing the deleted entity.
  - *Option B (Recommended - Pre-delete Guard + Soft Deletion `archivedAt`)*: Reject deletion if active offerings or published timetables reference the entity (`409 Conflict`), and implement soft deletion (`archivedAt: Date | null`) to preserve historical audit logs.
- **Rationale**: Academic records must remain auditable; hard deleting an educator corrupts existing timetables and breaks solver builds.

### Q6: Solver Soft Gap / Workload Optimization vs. Feasibility Speed
- **Current State**: Pure feasibility for 200 sessions solves in 8.84 seconds. However, adding gap minimization ($w=10$) introduces $O(|E| \times |D| \times |P|)$ big-M implication variables, causing timeouts (>30s) and 2.8GB RSS spikes on 800+ sessions.
- **Options**:
  - *Option A (Status Quo)*: Maintain current OR-Tools big-M formulation with increased timeout (300s).
  - *Option B (Recommended - Staged / Lexicographic Solving with Linear Gap Formulation)*: Solve Phase 1 (strict feasibility) in <10s; clamp hard constraints; apply linear windowed gap penalties with strict worker memory limits.
- **Rationale**: Guarantees fast timetable delivery while bounding CPU and memory consumption.

### Q7: Database Multi-Tenancy Architecture
- **Current State**: Shared database, shared collections, row-level discriminator `institutionId` enforced via `AsyncLocalStorage` and Mongoose `pre('find')` / `pre('save')` hooks.
- **Options**:
  - *Option A (Keep Discriminator Scoping - Recommended)*: Retain current `institutionId` discriminator, but harden missing composite indexes (`{ institutionId: 1, name: 1 }`), add query middleware guards, and remove redundant single-field `institutionId` indexes.
  - *Option B (Database-per-tenant)*: Dynamic connection pools per institution.
- **Rationale**: Discriminator model is simple, high-performing, and appropriate for current scale, provided composite indexes and query middleware are leak-proof.

### Q8: Cookie Path Architecture for Token Refresh & Logout
- **Current State**: `refreshToken` cookie is set with `Path=/api/auth/refresh`. When `POST /api/auth/logout` is invoked, browsers do NOT send the refresh cookie. As a result, the refresh token remains active in MongoDB until expiry.
- **Options**:
  - *Option A (Change Cookie Path to `/api/auth` - Recommended)*: Set `Path=/api/auth` so both `/api/auth/refresh` and `/api/auth/logout` receive the cookie.
  - *Option B (Accept Token in Body)*: Require frontend to store refresh token in memory and send in JSON body on logout.
- **Rationale**: Option A preserves HttpOnly security while fixing the logout invalidation defect cleanly.

---

## 4. Probing Order & Methodological Timeline

```
Step 1: Monorepo Build, Typecheck, and Test Suite Verification (Passed)
  ├── npm run typecheck (Node, Shared Types, Client) -> Exit 0
  ├── npm run lint (ESLint v9 flat config) -> Exit 0
  ├── Vitest Server Suite (145 tests x 3 consecutive passes) -> 0 Flakiness
  └── Python unittest Solver Suite (13 tests) -> Exit 0

Step 2: Solver Invariant Fuzzing & Determinism Verification (Passed)
  ├── Independent Validator (9 domain invariants)
  ├── 220 Randomized instances (130 feasible, 90 infeasible) -> 100% Invariant Pass
  └── Single-worker vs 4-worker Determinism Check -> 100% Bitwise Matrix Match

Step 3: Runtime Environment & Lifecycle Probing (Completed)
  ├── probe_env_failfast.ts (Weak secret rejections, missing required keys)
  └── Graceful shutdown & unhandled rejection verification

Step 4: Benchmarking & Profiling (Completed)
  ├── Solver Scalability Benchmark (50, 200, 450, 800 sessions)
  ├── API Runtime Latency Profiling (Health, Argon2id Login, List, PDF, CSV)
  └── MongoDB Explain Query Planner Probe (11 query patterns, index usage, in-memory sort)

Step 5: Security & Dependency Vulnerability Audits (Completed)
  ├── Git history plaintext secret scan (Found commit b9b77eb in build.md)
  ├── Docker Compose fallback secret review (docker-compose.prod.yml)
  ├── Multi-tenant IDOR / BOLA authorization matrix review
  └── npm audit (tinypool RCE, zod regex ReDoS/memory)
```

---

## 5. Artifacts & Evidence Registry

All empirical data files and reproduction harnesses are archived in `docs/audit/backend/evidence/`:
1. `fuzz_results.json`: Complete log of 220 randomized solver fuzz test instances.
2. `solver_validator.py`: Independent invariant verification script.
3. `fuzz_runner.py`: Scalable fuzz runner generating valid and conflicting test cases.
4. `determinism_test.json`: Single vs. multi-threaded solver run comparison.
5. `test_determinism.py`: Determinism verification harness.
6. `env_failfast_results.json`: Environment validation probe results.
7. `probe_env_failfast.ts`: Fail-fast runtime probe.
8. `solver_benchmarks.json`: Runtime, memory, and status benchmarks for 50-800 sessions.
9. `benchmark_solver.py`: Solver stress and benchmarking script.
10. `api_runtime_benchmarks.json`: API p50, p95, p99 latency figures across key endpoints.
11. `probe_api_runtime.ts`: API latency measurement script.
12. `mongo_explain_summary.json`: MongoDB execution stats, index scans, and in-memory sort flags.
13. `probe_mongo_explain.ts`: Query planner explain probe script.
14. `npm_audit.txt`: Raw output from `npm audit --json`.
