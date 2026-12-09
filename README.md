# ChronosAI - Multi-Tenant Autonomous Academic Timetable & Disruption Management SaaS

[![Node.js 22](https://img.shields.io/badge/Node.js-22.0+-green.svg?logo=nodedotjs)](https://nodejs.org)
[![React 19](https://img.shields.io/badge/React-19.0-blue.svg?logo=react)](https://react.dev)
[![Vite 6](https://img.shields.io/badge/Vite-6.0-646CFF.svg?logo=vite)](https://vitejs.dev)
[![TypeScript 5.7](https://img.shields.io/badge/TypeScript-5.7-3178C6.svg?logo=typescript)](https://www.typescriptlang.org)
[![MongoDB 7](https://img.shields.io/badge/MongoDB-7.0-47A248.svg?logo=mongodb)](https://www.mongodb.com)
[![Google OR-Tools](https://img.shields.io/badge/Google%20OR--Tools-CP--SAT-EA4335.svg?logo=google)](https://developers.google.com/optimization)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind-v4-06B6D4.svg?logo=tailwindcss)](https://tailwindcss.com)
[![Docker Ready](https://img.shields.io/badge/Docker-Ready-2496ED.svg?logo=docker)](https://www.docker.com)

> **Enterprise Academic Operating System**  
> An autonomous, mathematically proven, multi-tenant university course timetable scheduling and disruption management platform. Powered by **Google OR-Tools CP-SAT (Constraint Programming over SAT)**, **MERN Stack (MongoDB 7, Express 5, React 19, Node.js 22)**, **TypeScript**, and **Gemini NLP Agents**.

---

## 1. Executive Summary & Multi-Tenant Architecture

University timetable scheduling is an **NP-hard** combinatorial challenge. Traditional static schedules regularly fail due to faculty double-booking, room collisions, cohort overlaps, and sudden faculty leave.

ChronosAI v2 transforms the platform into an **Enterprise Multi-Tenant University SaaS**:
- **Strict Tenant Data Isolation**: Every institutional tenant operates in logical isolation. Express attaches an `AsyncLocalStorage` tenant context, while `tenantScopingPlugin` automatically injects `institutionId` into every Mongoose query, mutation, and aggregation pipeline.
- **Configurable Academic Time Structures**: Supports arbitrary operating days (Mon–Fri, Mon–Sat), custom period durations (45–90 min), flexible daily period counts (4–12 periods), and arbitrary break boundaries (recess, lunch, tea).
- **Mathematical Zero-Clash Guarantee**: Google OR-Tools CP-SAT solver guarantees 100% clash-free schedules across educators, venues, and student cohorts with minimal satisfiability cores (MUS) explaining infeasible constraints.
- **Autonomous Disruption Recovery**: Instant faculty leave substitution and room maintenance relocation preserving $\ge 97\%$ of unaffected sessions without human intervention.
- **Year-Round Academic Calendar & Exam Timetables**: Configurable working week (full day, half-day slot caps, 2nd & 4th Saturday off, optional Day-Order mode), holiday & vacation range overlays, reviewable holiday packs, bulk `.csv`/`.xlsx`/`.ics` import, live UGC/AICTE teaching-day shortfall detection, compensatory make-up scheduling, and clash-free exam datesheets.
- **Existing-Timetable Import & Audit**: Auto-detects Class/Educator/Venue grids or flat lists (`.xlsx`/`.csv`/`.tsv`), proposes Jaro-Winkler entity merges, audits across 5 categories, repairs clashes via OR-Tools with a before/after diff, and supports transactional commit + undo rollback with 90-day private storage retention.
- **Skippable Teacher Accounts & Portal**: Optional per-teacher or full-step skip in setup, NIST SP 800-63B passphrase policy, Argon2id hashing, one-time temporary credentials sheet, in-memory bulk uploads, and a read-only `/app/teacher` self-service portal.
- **Teacher & HOD Mobile Companion (`apps/mobile`)**: Expo / React Native (`@chronosai/mobile`) app with offline SQLite schedule cache, biometric/secure-store session handling, FCM push alerts, leave application & approval flows, and backend `AppVersionPolicy` governance (`X-App-Version` / `X-Client-Platform`).
- **Leave Ledger, Substitution & Privacy-Redacted ICS Feeds**: Transactional `LeaveDayOccupancy` overlap locks, append-only `LeaveLedgerEntry` balance accounting, automatic active/approved leave recalculation on calendar holiday updates, conflict-free substitute ranking, and tokenized privacy-redacted `.ics` calendar feeds.
- **Multi-Class Administrative Wall Charts**: Publication-grade A4 landscape vector PDF wall charts and dated year calendars with official institutional letterheads (and clean no-logo fallback), consolidated Excel/CSV spreadsheets, and `.ics` calendar feeds.

```
                      ┌──────────────────────────────────────────────┐
                      │          ChronosAI Web Client (SPA)          │
                      │   React 19 + Vite 6 + TypeScript + Tailwind   │
                      │   Interactive Matrix Grid, HUD & Onboarding  │
                      └──────────────────────┬───────────────────────┘
                                             │ HTTP REST / WebSocket
                                             ▼
                      ┌──────────────────────────────────────────────┐
                      │          ChronosAI API Gateway               │
                      │       Node.js 22 + Express 5 + TypeScript     │
                      │  AsyncLocalStorage Tenant Context + Mongoose  │
                      └──────────────┬──────────────────┬────────────┘
                                     │                  │
                Task Dispatch / HTTP │                  │ Scoped Queries
                                     ▼                  ▼
      ┌────────────────────────────────────┐      ┌─────────────────────────┐
      │        Redis 7.4 Message Bus       │      │     MongoDB 7.0 Cluster │
      │   Task Queue & PubSub Telemetry    │      │  Tenant Compound Stores │
      └──────────────────┬─────────────────┘      └─────────────────────────┘
                         │
      Worker Task Pickup │ (JSON Schema)
                         ▼
      ┌────────────────────────────────────┐
      │       Python Solver Microservice   │
      │   Python 3.12 + FastAPI + CP-SAT   │
      │   Google OR-Tools SAT Optimization │
      └────────────────────────────────────┘
```

---

## 2. Quickstart Guide

### 2.1 Prerequisites
- **Node.js**: v22.0.0 or higher
- **Python**: v3.12.0 or higher
- **Docker & Docker Compose**: For MongoDB and Redis containers
- **Package Manager**: `npm`

### 2.2 Clone & Install
```bash
git clone <repository_url>
cd "minor project"

# Install monorepo dependencies across root, packages, and apps
npm install

# Build shared workspace contracts (required before running server dev/migration/seed scripts on a fresh clone)
npm run build --workspace=@chronosai/shared-types
```

### 2.3 Environment Setup
Copy the sample environment file and configure cryptographic secrets:
```bash
cp .env.example .env
```
Key variables in `.env`:
- **Required**: `MONGODB_URI`, `REDIS_URL`, `JWT_ACCESS_SECRET` (>=32 chars), `JWT_REFRESH_SECRET` (>=32 chars), `CLIENT_URL`, `SOLVER_URL`
- **Security & Proxy**: `TRUST_PROXY` (`false` default; set hop count/CIDR only behind a trusted reverse proxy), `ENABLE_DNS_MX_CHECK` (`false` for offline/airgapped networks), `EXPOSE_DEBUG_TOKENS` (`false` default; `true` only in isolated `NODE_ENV=test` E2E)
- **Storage, AI & Notifications (Optional)**: `GEMINI_API_KEY`, `IMPORT_STORAGE_DIR`, `IMPORT_RETENTION_DAYS` (default `90`), `LEAVE_STORAGE_PROVIDER` (`local` or `s3`), `LEAVE_STORAGE_DIR`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `FCM_PROJECT_ID`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
*(In production, ensure `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are generated with `openssl rand -hex 32`)*.

### 2.4 Start Supporting Services (MongoDB, Redis & Solver)
```bash
# Starts MongoDB 7, Redis 7.4, and containerized OR-Tools solver (:8000):
docker compose up -d

# Or start only MongoDB & Redis if running the Python solver locally (see 2.5):
# docker compose up -d mongo redis
```

### 2.5 Database Migrations & Optional Sample Seed
```bash
# Apply versioned MongoDB indexes & schema migrations
npm run migrate:up --workspace=@chronosai/server
npm run migrate:status --workspace=@chronosai/server

# Optional: seed development campus data
npm run seed:dev --workspace=@chronosai/server
```

### 2.6 Start Python Solver Microservice (if not using Docker solver)
```bash
cd apps/solver
python -m venv venv

# Windows
.\venv\Scripts\activate
# Linux/macOS
# source venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --port 8000 --reload
```

### 2.7 Run Full-Stack Development
From the monorepo root:
```bash
# Starts Express API Gateway (:5000) and Vite React Client (:5173) concurrently
npm run dev:all
```
Visit **`http://localhost:5173`** to access the web application.

### 2.8 Mobile Companion (`apps/mobile`)
```bash
# Typecheck and run mobile unit/contract tests
npm run typecheck --workspace=@chronosai/mobile
npm run test --workspace=@chronosai/mobile

# Start Expo Metro bundler (configure EXPO_PUBLIC_API_URL to your gateway URL)
npm run start --workspace=@chronosai/mobile
```
Mobile clients send `X-App-Version` and `X-Client-Platform` headers checked against `AppVersionPolicy` (`/api/v1/system/app-versions`), returning `X-App-Update-Recommended` soft headers or `426 Upgrade Required` below `minSupportedVersion`.

---

## 3. Production Containerization (`docker-compose.prod.yml`)

The production deployment packages all services into optimized, multi-stage container images:

```bash
# 1. Validate Docker Compose configuration
docker compose -f docker-compose.prod.yml config

# 2. Build and launch all production services in detached mode
docker compose -f docker-compose.prod.yml up --build -d

# 3. View service status & healthchecks
docker compose -f docker-compose.prod.yml ps
```

| Service | Container Name | Image / Base | Internal Port | Host Port | Health Check |
|---|---|---|:---:|:---:|---|
| **Database** | `chronosai-mongo` | `mongo:7.0` | `27017` | `27017` | `mongosh --eval "db.adminCommand('ping')"` |
| **Cache & Bus** | `chronosai-redis` | `redis:7.4-alpine` | `6379` | `6379` | `redis-cli ping` |
| **Solver** | `chronosai-solver` | `python:3.12-slim` | `8000` | `8000` | `curl -f http://localhost:8000/health` |
| **API Gateway** | `chronosai-server` | `node:22-alpine` (non-root) | `5000` | `5000` | `curl -f http://localhost:5000/health` |
| **Web Client** | `chronosai-client` | `nginx:alpine` | `80` | `80` | `wget -q -O /dev/null http://localhost/` |

---

## 4. API Contract Highlights

All API endpoints follow RFC 7807 Problem Details for standardized error diagnostics.

| Domain | Route | Access | Description |
|---|---|:---:|---|
| **Auth** | `POST /api/auth/signup` | Public | Registers institution and initial root ADMIN account |
| **Auth** | `POST /api/auth/login` | Public | Authenticates credentials, issues `httpOnly` JWT cookies |
| **Auth** | `POST /api/auth/refresh` | Public | Atomic refresh token rotation with breach detection tripwire |
| **Auth** | `POST /api/auth/invite` | ADMIN | Dispatches 7-day cryptographically hashed user invitations |
| **Auth** | `GET /api/auth/me` | Authenticated | Inspects active user profile and tenant institution status |
| **Onboarding** | `GET /api/onboarding/state` | ADMIN/COORD | Fetches 8-step wizard progress and persistent draft state |
| **Onboarding** | `POST /api/onboarding/feasibility-check` | ADMIN/COORD | Pre-solve mathematical feasibility meter (bounds checking) |
| **Academic** | `GET /api/institution` | Authenticated | Reads institution profile, terminology, and time configuration |
| **Academic** | `GET/POST /api/departments` | ADMIN/COORD | Manages academic departments |
| **Academic** | `GET/POST /api/cohorts` | ADMIN/COORD/HOD | Cohort management & bulk section generator (`bulk-generate`) |
| **Academic** | `GET/POST /api/venues` | ADMIN/COORD | Physical classrooms and specialized computing laboratories |
| **Academic** | `GET/POST /api/educators` | ADMIN/COORD/HOD | Faculty roster, maximum hours, and qualified course competencies |
| **Academic** | `GET/POST /api/offerings` | ADMIN/COORD/HOD | Curricular allocation (Cohort $\times$ Course $\times$ Educator $\times$ Venue Type) |
| **Academic** | `GET/POST /api/rules` | ADMIN/COORD/HOD | Dynamic HOD rules (contiguous blocks, blackouts, quotas) |
| **Import** | `POST /api/import/csv/:entityType` | ADMIN/COORD | Atomic CSV batch ingestion with row-level error reporting |
| **Timetables** | `POST /api/timetables/solve` | ADMIN/COORD | Dispatches compilation payload to OR-Tools solver microservice |
| **Timetables** | `GET /api/timetables/active` | Authenticated | Retrieves current official institutional published timetable |
| **Timetables** | `PATCH /api/timetables/:id/publish` | ADMIN | Promotes draft to official published timetable (email verified) |
| **Timetables** | `POST /api/timetables/:id/disrupt` | ADMIN/COORD | Autonomous faculty absence & venue maintenance recovery engine |
| **Exports** | `GET /api/exports/pdf/wall-charts` | Authenticated | Streams publication-ready A4 landscape vector PDF wall charts |
| **Exports** | `GET /api/exports/csv/master` | Authenticated | Streams consolidated UTF-8 BOM CSV multi-class spreadsheet |
| **Calendar** | `GET/POST /api/v1/calendar/*` | Authenticated | Academic years, terms, events, bulk import, range projection & exam datesheets |
| **Timetable Import** | `POST /api/v1/import/timetable/*` | ADMIN/COORD | Existing-timetable upload, layout detection, 5-category audit, solver repair & rollback |
| **Teachers** | `POST /api/v1/teachers/provision` | ADMIN/HOD | Skippable teacher account provisioning, NIST SP 800-63B passwords & `/api/v1/teacher/me/*` |
| **Leave & Substitutions** | `GET/POST /api/v1/leave/*`, `/api/v1/substitutions/*` | Teaching / HOD / ADMIN | Transactional leave requests (`LeaveDayOccupancy` + `LeaveLedgerEntry`), approvals, holiday recalc, substitute ranking & notifications |
| **Mobile Version Policy** | `GET/PUT/DELETE /api/v1/system/app-versions` | Public GET / ADMIN write | Platform `AppVersionPolicy` rules (`android`, `ios`, `web`) with `426` & update headers |
| **OpenAPI Docs** | `GET /api/docs` | Public | Interactive OpenAPI 3.0.3 API reference and machine-readable JSON (`/api/docs/openapi.json`) |
| **Demo** | `POST /api/demo/seed` | Public | Seeds instant ephemeral demo sandbox with 2-hour TTL auto-expiry |
| **Audit** | `GET /api/audit-logs` | ADMIN | Query compliance audit logs scoped to active tenant |

See **[`docs/USER_GUIDE_NEW_FEATURES.md`](./docs/USER_GUIDE_NEW_FEATURES.md)** for step-by-step usage of the Year-Round Calendar, Existing-Timetable Import, and Skippable Teacher Accounts.

---

## 5. Security & OWASP Hardening Pass

ChronosAI is hardened against the OWASP Top 10 security vectors:

1. **Fail-Closed Tenant Scoping (IDOR Prevention)**:
   - All Mongoose queries, updates, and aggregations execute through `tenantScopingPlugin`, automatically binding `institutionId` from `AsyncLocalStorage`. Queries without active tenant context fail closed with an explicit exception.
2. **Zero Client-Side Token Storage**:
   - Access and refresh tokens are stored exclusively in `httpOnly`, `SameSite=Strict` secure cookies. Client-side JavaScript (`localStorage`) never has access to authentication credentials.
3. **Atomic Breached Token Reuse Tripwire**:
   - Every refresh operation revokes the presented refresh token and issues a new pair atomically. Replaying a previously revoked token flags an active compromise and immediately revokes all active sessions for that user account.
4. **Rate Limiting & Gateway Hardening**:
   - IP- and tenant-based rate limiters protect `/api/auth/login` (10 req/15 min), `/api/auth/signup` (5 req/15 min), `/api/auth/invite` (20 req/15 min), and `/api/import/csv/*` (30 req/15 min).
   - `helmet` security headers enforce strict MIME sniff prevention, clickjacking defense (`X-Frame-Options: SAMEORIGIN`), and Referrer policies.
5. **Sandboxed CSV File Uploads**:
   - Ingestion enforces a strict **5MB in-memory buffer limit** (`multer.memoryStorage()`), atomic multi-document validation before writing, and prototype pollution defenses against malicious keys (`__proto__`, `constructor`).
6. **Generic Auth Errors**:
   - Authentication endpoints return generic `401 Unauthorized` problem details on bad credentials, preventing username enumeration.
7. **Structured Audit Logging (`TASK-801`)**:
   - Immutable audit logs record `USER_LOGIN`, `USER_INVITED`, `CSV_IMPORT`, `RULE_CREATED`, `SOLVE_TRIGGERED`, `TIMETABLE_PUBLISHED`, and `SESSION_OVERRIDE` with IP, user-agent, diff, and compound indexing `{ institutionId: 1, action: 1, timestamp: -1 }`.
   - Request context tags every HTTP request with a unique `X-Request-Id`, and structured logs redact passwords, tokens, and authorization headers.

---

## 6. Monorepo Structure

```
minor project/
├── apps/
│   ├── client/                      # React 19 + Vite 6 + Tailwind v4 Web Client
│   │   ├── src/                     # Pages, Components, Hooks, Contexts
│   │   ├── nginx.conf               # Production Nginx SPA configuration
│   │   └── Dockerfile               # Multi-stage client Dockerfile
│   ├── mobile/                      # Expo / React Native Teacher & HOD Mobile App
│   │   ├── src/                     # Offline SQLite store, API client, screens
│   │   └── tests/                   # Mobile API & offline store tests
│   ├── server/                      # Node.js 22 + Express 5 API Gateway
│   │   ├── src/                     # Controllers, Models, Routes, Tenancy, Utils
│   │   ├── tests/                   # Unit & integration test suites
│   │   └── Dockerfile               # Workspace-scoped multi-stage production Dockerfile
│   └── solver/                      # Python 3.12 + FastAPI + Google OR-Tools CP-SAT
│       ├── engine/                  # Model builder, HOD encoders, MUS extractor
│       ├── tests/                   # Invariant test suite
│       ├── requirements.lock        # Pinned dependencies including psutil
│       └── Dockerfile               # Production solver microservice Dockerfile
├── packages/
│   └── shared-types/                # Shared TypeScript types, enums & Zod validation schemas
│       ├── src/                     # TimeConfig, Institution, User, Timetable, AuditLog, etc.
│       └── package.json
├── docs/
│   ├── operations/
│   │   └── backup-restore.md        # Database backup, restore & tenant export guide
│   └── plan/                        # Engineering blueprints, ADRs, and implementation logs
│       ├── 04-api-contract.md       # API endpoints and payload specifications
│       ├── 08-risk-register.md      # Security & operational mitigation protocols
│       ├── 09-task-breakdown.md     # Acceptance criteria matrix
│       └── RELEASE_NOTES_v2.md      # ChronosAI v2 Release Notes
├── docker-compose.yml               # Local development infrastructure (MongoDB, Redis, Solver)
├── docker-compose.prod.yml          # Production multi-container orchestration
├── build.md                         # MERN architecture and build guide
├── GLOSSARY.md                      # Canonical domain vocabulary
└── package.json                     # Monorepo root workspace scripts
```

---

## 7. Verification & Automated Test Suites

ChronosAI includes comprehensive verification gates across all packages:

```bash
# 1. Typecheck all workspaces (0 errors required)
npm run typecheck

# 2. Lint entire monorepo (0 errors, 0 warnings required)
npm run lint

# 3. Execute all unit, integration, and solver invariant tests
npm test

# 4. Compile all production builds
npm run build

# 5. Continuous Integration (all gates end-to-end)
npm run ci
```

### Verification Matrix Summary:
- **Server Test Suite**: 225 tests across 24 suites (`auth`, `tenancy`, `idor`, `rbac`, `rateLimit`, `csv-import`, `academic-crud`, `feasibility`, `solver-integration`, `solver-jobs`, `disruption`, `demo-seed`, `export`, `audit-log`, `health`, `calendar-projection`, `timetable-import`, `teacher-accounts`, `migrations-0004-0005`, `ai-constraint-eval`, `verify-email`, `sistec-seed`).
- **Client Test Suite**: 157 tests across 20 suites (`workspace-rewire`, `demo-sandbox`, `onboarding-wizard`, `use-wizard-autosave`, `ui-primitives`, `accessibility`, `calendar-working-week`, `timetable-import`, `teacher-accounts`, `routes`, `auth-forms`, etc.).
- **Solver Suite**: 22 tests verifying Google OR-Tools CP-SAT invariant satisfaction, warm-start/incremental repair, MUS diagnostics, and async job execution.
- **Shared Types**: 32 schema tests validating DTO boundaries, working-week rules, NIST SP 800-63B passphrases, and input invariants.
- **End-to-End Playwright Suite**: `npx tsx scripts/e2e-playwright.mjs` (full setup with skipped teachers, teacher account creation & forced rotation, messy `.xlsx` import-audit-repair-commit, holiday & teaching-days update, PDF exports with logo, and responsive 1440..390px light/dark/DPI checks).

---

## 8. Database Operations & Backups

Refer to **[`docs/operations/backup-restore.md`](./docs/operations/backup-restore.md)** for detailed automated snapshot procedures, point-in-time recovery commands, and tenant-isolated data export scripts.

---

## 9. License & Credits

Academic Minor Project: Designed and engineered for institutional academic operations excellence.  
All rights reserved © 2026 ChronosAI Team.
