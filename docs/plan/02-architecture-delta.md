# 02. Architecture Delta & System Evolution

**Status**: SPECIFICATION  
**Scope**: Transition from Single-Institution Demo to Multi-Tenant SaaS Academic Operating System  
**Frameworks**: Node.js 22 · Express 5 · MongoDB 7 · Redis 7.4 · React 19 · Vite 6 · Tailwind v4 · Python 3.12 (Google OR-Tools CP-SAT)  

---

## 1. High-Level Architecture Comparison

### Current Baseline Architecture (Single-Institution Demo)
The current repository contains an interactive React 19 client (`apps/client/`) populated by a hardcoded static academic dataset (`initialTimetableData.ts` with CSE-3A, CSE-3B, ECE-2A, and AIML-3A). A standalone Python script (`generate_and_export_timetables.py`) handles offline CP-SAT compilation for that single hardcoded institutional configuration.

```
+-------------------------------------------------------------------------+
| apps/client (React 19 + Vite 6 + Tailwind v4)                          |
| Hardcoded CSE/ECE Baseline Dataset -> TimetableGrid & ExportBar         |
+-------------------------------------------------------------------------+
                                   | (Simulated in-memory)
                                   v
+-------------------------------------------------------------------------+
| generate_and_export_timetables.py (Fixed 5-day x 8-slot Python script) |
| Writes fixed exports to exports/                                        |
+-------------------------------------------------------------------------+
```

---

### Target Architecture (ChronosAI v2 Multi-Tenant SaaS)
ChronosAI v2 elevates the platform into an enterprise multi-tenant system serving unlimited universities. Every HTTP request, database document, background task, websocket event, and export is strictly partitioned by `institutionId`.

```
                                  BROWSER CLIENT (React 19 + Vite 6 + Tailwind v4)
  +---------------------------------------------------------------------------------------------------+
  |  Public Landing (/)   |   Auth (/login, /signup)   |   Onboarding Wizard (/onboarding/*)         |
  |                       |                            |   - Steps 1-8 with 800ms Debounced Autosave  |
  +---------------------------------------------------------------------------------------------------+
  |  Workspace (/app/*)                                                                               |
  |  - Tenant-Aware Navbar, Telemetry HUD, Dynamic 2D Grid, HOD Rule Assistant, Batch Export Center   |
  +---------------------------------------------------------------------------------------------------+
                                   | HTTPS REST (Credentials: include)
                                   | WebSocket (WSS for Solver Stream)
                                   v
                         CHRONOSAI API GATEWAY (Node.js 22 + Express 5 + TypeScript)
  +---------------------------------------------------------------------------------------------------+
  |  [Security Layer] Helmet, Strict CORS (CLIENT_URL), Express-Rate-Limit (Auth & Global)             |
  |  [Auth Middleware] JWT Verifier (httpOnly cookie) -> Injects req.user & req.institutionId         |
  |  [Tenancy Plugin Layer] Mongoose 8 Repository Hook (Auto-injects { institutionId } on all queries)|
  |  [Domain Controllers] Auth, Institution, Onboarding, Venues, Educators, Courses, Timetables       |
  |  [NLP Agent Service] Gemini 2.5 Flash HOD Rule Parser & MUS Explanation Synthesizer               |
  |  [Solver Queue Adapter] SolveRequestBuilder -> BullMQ Producer (Tenant-keyed job isolation)       |
  +---------------------------------------------------------------------------------------------------+
                  |                                     |                                |
                  | Mongoose Queries                    | Task Enqueue                   | PubSub Events
                  v                                     v                                v
        +-----------------------+            +---------------------+          +---------------------+
        |  MongoDB 7.0 Cluster  |            |   Redis 7.4 Bus     |          |  WebSocket Gateway  |
        |  Tenant-First Indexes |            |  - BullMQ Queues    |          |  (Socket.IO/ws)     |
        |  { institutionId: 1 } |            |  - Session / PubSub |          |  Live Solver Stream |
        +-----------------------+            +---------------------+          +---------------------+
                                                        |
                                                        | Worker Task Pickup (Self-Contained JSON)
                                                        v
                                         PYTHON SOLVER WORKER (FastAPI + CP-SAT)
                             +---------------------------------------------------------------+
                             |  - Reads Parameterized Time Grid (Days x Slots x Breaks)      |
                             |  - Models Hard Invariants: Educator, Venue, Cohort, Breaks   |
                             |  - Models Advanced Rules: Contiguous Labs, Elective Baskets   |
                             |  - Models Student Groups (A1, A2) Subgroup Exclusivity        |
                             |  - Emits Heartbeat & Progress (0% -> 100%) to Redis PubSub    |
                             |  - Minimal Unsatisfiable Subset (MUS) Extractor on Failure    |
                             +---------------------------------------------------------------+
```

---

## 2. Structural & Architectural Deltas

| Architectural Dimension | Current State (`v1`) | Target Multi-Tenant SaaS (`v2`) | Impact & Migration |
|---|---|---|---|
| **Data Scope** | Single fixed institution (CSE/ECE/AIML) hardcoded in client. | Unlimited isolated university tenants (`Institution` model). | Complete schema parameterization; dynamic entity generation. |
| **Authentication** | None (in-memory demo). | JWT (15-min access in `httpOnly` secure cookie) + Rotating DB Refresh Tokens (7-day). | Production auth gateway; Argon2id password hashing; password reset flows. |
| **User Roles** | Implicit admin. | Hierarchical RBAC: `ADMIN` (institution owner), `HOD` (department), `COORDINATOR` (editor), `VIEWER` (read-only). | Endpoint-level permission guards; route guard middleware. |
| **Time Structure** | Fixed 5 days (Mon–Fri) $\times$ 8 slots (09:00–17:00), lunch fixed at 13:00. | Fully dynamic `timeConfig`: custom days (Mon–Sat), custom slot lengths (30/45/50/60m), custom break intervals. | Replaces integer literals (`min:1, max:5`, `min:0, max:7`) with tenant-driven validation. |
| **Solver Payload** | Static Python dataclass. | Self-contained, fully parameterized JSON payload emitted by `SolveRequestBuilder`. | Python CP-SAT solver receives 100% of dimensions and constraints from JSON. |
| **Break Handling** | Visual divider in UI. | First-class solver constraint: forbidden timeslot intervals. Multi-slot sessions cannot straddle breaks. | Lab experiments guaranteed contiguous without midday lunch fracture. |
| **Elective Baskets** | Not modeled. | Concurrently scheduled elective pools across distinct venues with distributed headcounts. | Supports Choice-Based Credit System (CBCS) university curricula. |
| **Student Groups** | Not modeled. | Partitioned lab sections (e.g. Batch A1 & A2) with cohort-level lecture non-overlap invariants. | Solves low-capacity laboratory scheduling bottlenecks. |
| **Onboarding** | None (jump straight into timetable). | 8-Step Stepper Wizard with 800ms debounced autosave, CSV batch ingestion, and live feasibility meter. | Frictionless self-service setup for new universities. |
| **Landing Experience** | None (browser opens directly to dashboard). | Anti-slop, architectural landing page with live interactive mini-grid solver simulation. | Enterprise customer acquisition and conversion. |
| **Workspace Integration** | Reads from static TypeScript memory. | React Query / Fetch hooks consuming authenticated `/api/*` endpoints with caching and mutation invalidation. | Real-time synchronization with server state. |

---

## 3. Detailed Component & Seam Delta

```mermaid
flowchart TD
    subgraph Client ["Client Layer (apps/client)"]
        Landing["Landing Page (/)"]
        AuthViews["Auth (/signup, /login)"]
        Wizard["Onboarding Wizard (/onboarding/*)"]
        Workspace["Academic Workspace (/app/*)"]
        Settings["Settings Area (/app/settings/*)"]
    end

    subgraph Gateway ["Express 5 API Gateway (apps/server)"]
        AuthMiddleware["Auth & Tenant Guard"]
        TenancyHook["Mongoose Tenant Injector Plugin"]
        FeasibilityEngine["Feasibility Meter Service"]
        SolveBuilder["SolveRequestBuilder"]
        CSVIngest["CSV Ingestion & Validation Pipeline"]
    end

    subgraph DataStore ["Persistence & Queue Layer"]
        MongoDB[(MongoDB 7.0<br/>Tenant Compound Indexes)]
        RedisBus[(Redis 7.4<br/>BullMQ & PubSub)]
    end

    subgraph Worker ["Solver Microservice (apps/solver)"]
        CPSATWorker["Python 3.12 Worker"]
        MUSDiagnostic["MUS Conflict Extractor"]
    end

    Landing --> AuthViews
    AuthViews --> Wizard
    Wizard --> Workspace
    Workspace --> Settings

    AuthViews --> AuthMiddleware
    Wizard --> AuthMiddleware
    Workspace --> AuthMiddleware
    Settings --> AuthMiddleware

    AuthMiddleware --> TenancyHook
    TenancyHook --> MongoDB
    Wizard --> FeasibilityEngine
    Wizard --> CSVIngest
    CSVIngest --> TenancyHook
    
    Wizard --> SolveBuilder
    Workspace --> SolveBuilder
    SolveBuilder --> RedisBus
    RedisBus --> CPSATWorker
    CPSATWorker -.-> MUSDiagnostic
    CPSATWorker -.->|Progress Stream| RedisBus
    RedisBus -.->|WebSocket Relay| Workspace
    CPSATWorker -->|Completed Timetable| MongoDB
```

---

## 4. Multi-Tenancy Enforcement Seam (`TenancyHook`)

To prevent catastrophic cross-tenant data leakage (IDOR vulnerabilities), no controller is permitted to manually construct tenant filters. A centralized Mongoose plugin intercepts every database operation:

```typescript
// packages/server/src/plugins/tenantScopingPlugin.ts
import { Schema } from 'mongoose';

export function tenantScopingPlugin(schema: Schema) {
  // 1. Ensure institutionId exists on the schema
  if (!schema.path('institutionId')) {
    schema.add({
      institutionId: {
        type: Schema.Types.ObjectId,
        ref: 'Institution',
        required: true,
        index: true
      }
    });
  }

  // 2. Pre-find hook auto-injects institutionId from AsyncLocalStorage context
  schema.pre(/^find/, function (this: any) {
    const currentTenant = TenantContext.getTenantId();
    if (currentTenant) {
      this.where({ institutionId: currentTenant });
    }
  });

  // 3. Pre-save hook enforces institutionId on all new records
  schema.pre('save', function (this: any, next) {
    const currentTenant = TenantContext.getTenantId();
    if (currentTenant && !this.institutionId) {
      this.institutionId = currentTenant;
    }
    next();
  });
}
```

---

## 5. Session & Token Lifecycle Seam

```
1. Client POST /api/auth/login { email, password }
2. Server verifies password via Argon2id.
3. Server generates:
   - Access Token (JWT, 15m expiration, claims: { userId, institutionId, role })
   - Refresh Token (Cryptographic random 64-char hex, stored as SHA-256 hash in DB, 7-day expiration)
4. Response headers:
   - Set-Cookie: accessToken=...; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=900
   - Set-Cookie: refreshToken=...; HttpOnly; Secure; SameSite=Strict; Path=/api/auth/refresh; Max-Age=604800
5. Client makes API requests: Browser automatically includes cookies.
6. When access token expires (15m): Client HTTP client transparently calls POST /api/auth/refresh.
7. Server rotates refresh token (invalidates old token, issues new pair).
8. On logout: DB mark refresh token revoked; clear both cookies.
```
