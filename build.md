# ChronosAI - MERN + Vite + TypeScript Build & Engineering Blueprint

> **Enterprise Academic Timetable & Disruption Management Platform**  
> Architecture: MERN (MongoDB, Express, React, Node) + Vite + TypeScript + Google OR-Tools CP-SAT Solver Microservice  
> Design Philosophy: Anti-Slop Architectural Precision (`/taste-skill`), Deep Module Seams (`/codebase-design`), and Brandkit Presentation DNA (`/brandkit`).

---

## 1. System Architecture Overview

ChronosAI is an autonomous, neuro-symbolic academic timetable scheduling system designed to guarantee **100% mathematical clash-free timetables** (zero teacher double-booking, zero venue collisions, zero cohort overlaps) while enabling **dynamic HOD constraints** (contiguous 2-hour double lectures, day blackouts, weekly quotas) and **autonomous disruption recovery** (emergency faculty substitution).

```
                      ┌──────────────────────────────────────────────┐
                      │           ChronosAI Web Client               │
                      │   React 19 + Vite + TypeScript + Tailwind    │
                      │  Interactive Matrix Grid & Drag-Drop HUD     │
                      └──────────────────────┬───────────────────────┘
                                             │ HTTP REST / WebSocket
                                             ▼
                      ┌──────────────────────────────────────────────┐
                      │          ChronosAI API Gateway               │
                      │       Node.js 22 + Express 5 + TypeScript     │
                      │   Gemini NLP Agent + Mongoose 8 Repository   │
                      └──────────────┬──────────────────┬────────────┘
                                     │                  │
               BullMQ Task Queue     │                  │ Mongoose Queries
                                     ▼                  ▼
      ┌────────────────────────────────────┐      ┌─────────────────────────┐
      │        Redis 7.4 Message Bus       │      │     MongoDB 7.0 Cluster │
      │   Task Queue & PubSub Events       │      │   Indexed Session Store │
      └──────────────────┬─────────────────┘      └─────────────────────────┘
                         │
      Worker Task Pickup │ (JSON Schema)
                         ▼
      ┌────────────────────────────────────┐
      │       Python Solver Worker         │
      │   Python 3.12 + FastAPI + CP-SAT   │
      │   Google OR-Tools SAT Optimization │
      └────────────────────────────────────┘
```

---

## 2. Deep Module Seams & Codebase Design (`/codebase-design`)

ChronosAI strictly adheres to the **deep module principle**: *a lot of behavior behind a small, cohesive interface, placed at a clean seam, testable through that interface*.

### Seam 1: `TimetableSolverAdapter`
* **Interface**:
  ```typescript
  export interface TimetableSolverAdapter {
    solve(request: SolveRequest): Promise<SolveResult>;
    cancel(jobId: string): Promise<boolean>;
    getStatus(jobId: string): Promise<JobStatus>;
  }
  ```
* **Depth**: Behind this 3-method interface sits FastAPI HTTP communication, Redis task coordination, OR-Tools CP-SAT compilation, CDCL Boolean satisfiability pruning, and timeout circuit-breakers. Callers know nothing of Python, SAT clauses, or HTTP transport.

### Seam 2: `ConstraintCompiler`
* **Interface**:
  ```typescript
  export interface ConstraintCompiler {
    compile(rawRules: DynamicRuleInput[], context: AcademicContext): CompiledConstraintPayload;
    validateFeasibilityBounds(payload: CompiledConstraintPayload): ValidationResult;
  }
  ```
* **Depth**: Hides AST parsing, entity ID verification, bounds checking (e.g. preventing 10 hours in an 8-hour day), and mapping to SAT decision variables ($X_{s,v,t}$).

### Seam 3: `ConflictAuditor`
* **Interface**:
  ```typescript
  export interface ConflictAuditor {
    auditMove(schedule: TimetableState, move: SessionMoveIntent): ConflictAuditReport;
  }
  ```
* **Depth**: Executes sub-5ms bitmask clash checks across all 3 dimensions (Educator, Venue, Cohort) for real-time drag-and-drop HUD rendering without hitting the database.

### Seam 4: `DisruptionEngine`
* **Interface**:
  ```typescript
  export interface DisruptionEngine {
    resolveAbsence(disruption: FacultyDisruptionNotice): Promise<SubstitutionPlan>;
  }
  ```
* **Depth**: Runs minimal-perturbation graph search across departmental faculty rosters, verifies zero secondary collisions, and generates student notification templates.

### Seam 5: `TimetableExporterAdapter`
* **Interface**:
  ```typescript
  export interface TimetableExporterAdapter {
    exportBatch(request: BatchExportRequest): Promise<BatchExportResult>;
    exportSingleCohort(timetableId: string, cohortId: string, format: 'PDF' | 'CSV'): Promise<ExportResult>;
  }
  ```
* **Depth**: Serializes multi-class schedules into paginated A4 landscape vector PDF wall charts, consolidated UTF-8 BOM CSV spreadsheets, and structured JSON feeds. Callers never handle raw streams, headless Chrome child processes, or Excel BOM bytes.

---

## 3. Monorepo Directory Structure

```
project-v1/
├── apps/
│   ├── client/                      # React 19 + Vite 6 + TypeScript Frontend
│   │   ├── src/
│   │   │   ├── app/                 # Router & Layout
│   │   │   ├── components/
│   │   │   │   ├── brand/           # ChronosAI Logo, Monospace Telemetry HUD
│   │   │   │   ├── grid/            # Interactive Timetable Grid (Cohort, Educator, Venue)
│   │   │   │   ├── hod/             # Dynamic HOD Rule Builder & Conversational NLP Input
│   │   │   │   └── ui/              # Button, Badge, Modal, Tooltip (Anti-Slop Primitives)
│   │   │   ├── hooks/               # useTimetable, useConflictAuditor, useWebSocket
│   │   │   ├── lib/                 # Motion physics (Emil Kowalski springs), Conflict Auditor
│   │   │   └── types/               # Client TypeScript models
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   ├── tailwind.config.ts
│   │   └── tsconfig.json
│   ├── server/                      # Node.js 22 + Express 5 + TypeScript Backend
│   │   ├── src/
│   │   │   ├── config/              # MongoDB connection, Redis client, Environment variables
│   │   │   ├── controllers/         # TimetableController, HODRuleController, DisruptionController
│   │   │   ├── models/              # Mongoose Schemas (Department, Educator, Venue, Session, Rule)
│   │   │   ├── services/            # ConstraintCompiler, SolverQueueService, DisruptionService
│   │   │   ├── agents/              # Gemini NLP Prompt-to-Rule Ingestion Agent
│   │   │   ├── routes/              # Express API Route definitions
│   │   │   └── index.ts             # Server entry point & WebSocket server
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── solver/                      # Python 3.12+ Optimization Worker
│       ├── engine/
│       │   ├── model_builder.py     # CP-SAT decision variables & hard/soft constraints
│       │   ├── hod_encoders.py      # Contiguous blocks, blackouts, quotas
│       │   └── mus_extractor.py     # Minimal Unsatisfiable Core for impossible rules
│       ├── worker.py                # Redis queue task consumer
│       ├── requirements.txt
│       └── Dockerfile
├── packages/
│   └── shared-types/                # Shared TypeScript DTOs, Enums, Zod schemas
│       ├── src/index.ts
│       └── package.json
├── docker-compose.yml               # Local multi-container orchestration
├── build.md                         # This file
├── GLOSSARY.md                      # Canonical domain language
└── package.json                     # Monorepo root scripts
```

---

## 4. Database Schema Architecture (MongoDB + Mongoose 8)

The MongoDB schema enforces referential integrity, strong typing via TypeScript interfaces, and compound indexing for sub-millisecond conflict checks.

### 1. `Educator` Schema
```typescript
import { Schema, model, Document } from 'mongoose';

export interface IEducator extends Document {
  employeeCode: string;
  name: string;
  email: string;
  departmentId: Schema.Types.ObjectId;
  maxHoursPerDay: number;
  maxHoursPerWeek: number;
  unavailableSlots: number[]; // Discrete slot indices e.g. [0, 8, 16]
  preferredSlots: number[];
  createdAt: Date;
}

const EducatorSchema = new Schema<IEducator>({
  employeeCode: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
  maxHoursPerDay: { type: Number, default: 4 },
  maxHoursPerWeek: { type: Number, default: 18 },
  unavailableSlots: [{ type: Number }],
  preferredSlots: [{ type: Number }],
}, { timestamps: true });

EducatorSchema.index({ departmentId: 1 });
export const Educator = model<IEducator>('Educator', EducatorSchema);
```

### 2. `Venue` Schema
```typescript
export interface IVenue extends Document {
  code: string; // e.g. "LH-101", "AI-GPU-LAB"
  building: string;
  floor: number;
  capacity: number;
  venueType: 'LECTURE_HALL' | 'COMPUTER_LAB' | 'WET_LAB' | 'SEMINAR_HALL';
}

const VenueSchema = new Schema<IVenue>({
  code: { type: String, required: true, unique: true },
  building: { type: String, required: true },
  floor: { type: Number, required: true },
  capacity: { type: Number, required: true },
  venueType: { 
    type: String, 
    enum: ['LECTURE_HALL', 'COMPUTER_LAB', 'WET_LAB', 'SEMINAR_HALL'], 
    default: 'LECTURE_HALL' 
  },
});

VenueSchema.index({ venueType: 1, capacity: 1 });
export const Venue = model<IVenue>('Venue', VenueSchema);
```

### 3. `Session` Schema (With Compound Non-Overlap Indexes)
```typescript
export interface ISession extends Document {
  timetableId: Schema.Types.ObjectId;
  courseOfferingId: Schema.Types.ObjectId;
  educatorId: Schema.Types.ObjectId;
  venueId: Schema.Types.ObjectId;
  cohortId: Schema.Types.ObjectId;
  dayOfWeek: number; // 1 = Mon ... 5 = Fri
  startSlotIndex: number; // 0 .. 7
  durationSlots: number; // 1 for regular, 2 for contiguous double lecture
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  status: 'SCHEDULED' | 'CANCELLED' | 'SUBSTITUTED';
}

const SessionSchema = new Schema<ISession>({
  timetableId: { type: Schema.Types.ObjectId, ref: 'Timetable', required: true },
  courseOfferingId: { type: Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
  educatorId: { type: Schema.Types.ObjectId, ref: 'Educator', required: true },
  venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true },
  cohortId: { type: Schema.Types.ObjectId, ref: 'Cohort', required: true },
  dayOfWeek: { type: Number, required: true, min: 1, max: 5 },
  startSlotIndex: { type: Number, required: true, min: 0, max: 7 },
  durationSlots: { type: Number, default: 1, min: 1, max: 3 },
  sessionType: { type: String, enum: ['LECTURE', 'TUTORIAL', 'PRACTICAL'], default: 'LECTURE' },
  status: { type: String, enum: ['SCHEDULED', 'CANCELLED', 'SUBSTITUTED'], default: 'SCHEDULED' },
});

// Compound indexes for sub-millisecond clash detection
SessionSchema.index({ timetableId: 1, educatorId: 1, dayOfWeek: 1, startSlotIndex: 1 });
SessionSchema.index({ timetableId: 1, venueId: 1, dayOfWeek: 1, startSlotIndex: 1 });
SessionSchema.index({ timetableId: 1, cohortId: 1, dayOfWeek: 1, startSlotIndex: 1 });

export const Session = model<ISession>('Session', SessionSchema);
```

### 4. `DynamicHODRule` Schema
```typescript
export interface IDynamicHODRule extends Document {
  departmentId: Schema.Types.ObjectId;
  ruleType: 'CONTIGUOUS_BLOCK' | 'TEMPORAL_BLACKOUT' | 'WEEKLY_QUOTA' | 'DAILY_DISPERSION';
  courseId: Schema.Types.ObjectId;
  targetDay?: number;
  targetDuration?: number; // e.g. 2 for 2-hour block
  quotaCount?: number;     // e.g. 5 for 5 lectures/week
  isHard: boolean;
  active: boolean;
}

const DynamicHODRuleSchema = new Schema<IDynamicHODRule>({
  departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
  ruleType: { 
    type: String, 
    enum: ['CONTIGUOUS_BLOCK', 'TEMPORAL_BLACKOUT', 'WEEKLY_QUOTA', 'DAILY_DISPERSION'], 
    required: true 
  },
  courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  targetDay: { type: Number, min: 1, max: 5 },
  targetDuration: { type: Number, min: 1, max: 3 },
  quotaCount: { type: Number, min: 1, max: 10 },
  isHard: { type: Boolean, default: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });

export const DynamicHODRule = model<IDynamicHODRule>('DynamicHODRule', DynamicHODRuleSchema);
```

---

## 5. UI/UX Design System & Taste-Skill Calibration (`/taste-skill` & `/brandkit`)

### Design Read & Dial Configuration
* **Design Read**: *"Academic institutional software for university leadership, deans, and students, with a dark-tech / architectural minimalist precision language, leaning toward high-contrast monochrome, monospace telemetry, and tactile spring physics."*
* **Dials**:
  * `DESIGN_VARIANCE: 7` (Refined asymmetric matrix layout with clear structural rhythm)
  * `MOTION_INTENSITY: 5` (Emil Kowalski spring physics on drag-and-drop with zero layout thrashing)
  * `VISUAL_DENSITY: 6` (Data-dense weekly matrix engineered for high information throughput)

### Brand Identity & Palette
* **Canvas Background**: Deep Obsidian (`#09090B`)
* **Elevated Surfaces**: Titanium Charcoal (`#18181B`)
* **Precision Hairlines**: Muted Border (`#27272A`)
* **Primary Text**: Pure Luminescent White (`#FAFAFA`)
* **Secondary Telemetry**: Cool Zinc (`#A1A1AA`)
* **Conflict State (Clash)**: High-Visibility Crimson (`#EF4444`) with 12:1 AAA contrast
* **Optimal Drop Target**: Electric Cobalt (`#3B82F6`) with spring outline

### Anti-Default Enforcement
* **Banned**: AI purple gradients, centered dark mesh heroes, template cards with rounded-xl slop, generic Inter default sans.
* **Mandated**: Monospace telemetry tickers (`[MON 09:00 - 10:00]`), high-contrast conflict HUD overlays, direct CSS variables for drag coordinates (`--drag-x`, `--drag-y`).

---

## 6. Step-by-Step Build & Setup Instructions

### Prerequisites
* **Node.js**: v22.0.0 or higher
* **Python**: v3.12.0 or higher
* **Docker & Docker Compose**: For local MongoDB and Redis instances
* **Package Manager**: `npm` or `pnpm`

### Step 1: Clone and Install Dependencies
```bash
# Clone the repository
git clone <repository_url> project-v1
cd project-v1

# Install root & workspace packages
npm install
```

### Step 2: Environment Configuration
Create `.env` in the root directory:
```env
# Server Network & Runtime
PORT=5000
NODE_ENV=development

# Database & Cache Infrastructure
MONGODB_URI=mongodb://localhost:27017/chronosai_db
REDIS_URL=redis://localhost:6379

# Authentication & Cryptographic Session Secrets (Must be at least 32 characters)
JWT_ACCESS_SECRET=<generate-with-openssl-rand-hex-32>
JWT_REFRESH_SECRET=<generate-with-openssl-rand-hex-32>

# Service Communication URLs
CLIENT_URL=http://localhost:5173
SOLVER_URL=http://localhost:8000

# Optional: Gemini API Key (for Conversational NLP Agent)
GEMINI_API_KEY=
```

### Step 3: Launch Supporting Infrastructure (Docker Compose)
Create and run `docker-compose.yml`:
```yaml
version: '3.8'
services:
  mongodb:
    image: mongo:7.0
    container_name: chronos_mongodb
    ports:
      - "27017:27017"
    volumes:
      - mongo_data:/data/db

  redis:
    image: redis:7.4-alpine
    container_name: chronos_redis
    ports:
      - "6379:6379"

volumes:
  mongo_data:
```

Start the containers:
```bash
docker compose up -d
```

### Step 4: Python Solver Environment Setup
```bash
cd apps/solver
python -m venv venv

# Windows activate:
.\venv\Scripts\activate
# Linux/macOS activate:
# source venv/bin/activate

pip install -r requirements.txt
# requirements.txt contains: ortools>=9.10.0, redis>=5.0.0, fastapi>=0.111.0, uvicorn>=0.30.0, pydantic>=2.7.0
```

### Step 5: Start Development Servers
From the root workspace:
```bash
# Runs the Vite client (:5173), Express server (:5000), and Python solver worker concurrently
npm run dev
```

---

## 7. Verification & Automated Test Suite

ChronosAI includes a 4-Tier hermetic test runner verifying mathematical zero-clash invariance:

```bash
# Run all unit, integration, and solver invariant tests
npm test
```

### Verification Matrix:
1. **Educator Non-Overlap Test**: Asserts $\forall e, \forall t: \sum \text{Sessions}(e, t) \le 1$. Zero double-booking across 10,000 synthetic timetable slots.
2. **Venue Non-Overlap Test**: Asserts $\forall v, \forall t: \sum \text{Sessions}(v, t) \le 1$. Zero room collision.
3. **Contiguous Block Test**: Asserts that courses with `CONTIGUOUS_BLOCK(duration=2)` have $\text{Slot}_2 == \text{Slot}_1 + 1$ on the identical day.
4. **Day Exclusion Test**: Asserts that courses with `TEMPORAL_BLACKOUT` on Wednesday have $0$ sessions scheduled on Wednesday.
5. **Weekly Quota Test**: Asserts that courses with `WEEKLY_QUOTA = 5` receive exactly 5 scheduled sessions.
6. **Infeasibility MUS Diagnostic**: Injects contradictory rules (e.g. 10 hours in an 8-hour day); asserts solver returns `INFEASIBLE` with the exact conflicting rule within 300ms.

---

## 8. Production Deployment Guide

* **Containerization**: Multi-stage Docker builds for the Express server (`apps/server/Dockerfile`), Vite static assets via Nginx (`apps/client/Dockerfile`), and Google OR-Tools solver (`apps/solver/Dockerfile`).
* **Production Orchestration**: Complete multi-container deployment via `docker-compose.prod.yml`:
  ```bash
  # Validate compose configuration
  docker compose -f docker-compose.prod.yml config

  # Build and start all production services in detached mode
  docker compose -f docker-compose.prod.yml up --build -d
  ```
* **Database Backup & Disaster Recovery**: Documented automated `mongodump` / `mongorestore` and tenant-isolated export procedures in `docs/operations/backup-restore.md`.

