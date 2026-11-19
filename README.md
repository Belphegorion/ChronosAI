# ChronosAI — Autonomous AI College Timetable & Disruption Management System

[![Node.js 22](https://img.shields.io/badge/Node.js-22.0+-green.svg?logo=nodedotjs)](https://nodejs.org)
[![React 19](https://img.shields.io/badge/React-19.0-blue.svg?logo=react)](https://react.dev)
[![Vite 6](https://img.shields.io/badge/Vite-6.0-646CFF.svg?logo=vite)](https://vitejs.dev)
[![TypeScript 5.7](https://img.shields.io/badge/TypeScript-5.7-3178C6.svg?logo=typescript)](https://www.typescriptlang.org)
[![MongoDB 7](https://img.shields.io/badge/MongoDB-7.0-47A248.svg?logo=mongodb)](https://www.mongodb.com)
[![Google OR-Tools](https://img.shields.io/badge/Google%20OR--Tools-CP--SAT-EA4335.svg?logo=google)](https://developers.google.com/optimization)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind-v4-06B6D4.svg?logo=tailwindcss)](https://tailwindcss.com)

> **College Academic Minor Project**  
> An enterprise-grade, conflict-free, neuro-symbolic academic timetable scheduling and disruption management platform. Powered by **Google OR-Tools CP-SAT**, **MERN (MongoDB, Express, React, Node)**, **Vite**, **TypeScript**, and **Gemini NLP Agents**.

---

## 1. Executive Summary & Problem Space

In higher education, generating the master semester timetable is an **NP-hard** combinatorial nightmare. Manual spreadsheets and naive heuristic algorithms regularly cause critical operational failures:
* **The Primary Educator Clash**: An instructor mistakenly assigned to teach two distinct cohorts in two different classrooms at the same time (*"classes in different classes"*).
* **Venue Double-Booking**: Two lectures or laboratory sections arriving at the same auditorium or computing facility simultaneously.
* **Student Cohort Collisions**: Compulsory subjects for degree-track cohorts overlapping, blocking student academic progression.
* **Faculty Ergonomic Burnout**: Instructors assigned 5 consecutive lecture hours or saddled with 6-hour idle gaps between classes.
* **The Disruption Paralysis**: When a faculty member takes emergency medical leave, administrators are forced to rewrite schedules manually, creating cascading secondary clashes.

### The ChronosAI Solution
ChronosAI solves this with a **Hybrid Neuro-Symbolic Architecture**:
1. **Mathematical Backbone (Symbolic)**: Google OR-Tools CP-SAT (Constraint Programming over SAT) mathematically guarantees **100% clash-free schedules** in under 5 seconds.
2. **Conversational AI Layer (Neural)**: Gemini LLM agent translates natural language HOD instructions into formal solver constraints, explains trade-offs, and autonomously resolves disruptions with minimal timetable perturbation.

---

## 2. Dynamic HOD Administrative Constraints

Heads of Department (HODs) can inject dynamic constraints at runtime without altering core system code:
* **Contiguous Lecture Blocks (2-Hour Double Lectures)**: Merges two 1-hour sessions into an unbroken back-to-back block on the same day in the same room.
* **Temporal Day Blackouts ("No Lecture Today")**: Prohibits a specific subject or faculty member from being scheduled on a designated day (e.g., *"No Operating Systems on Wednesday"*).
* **Weekly Session Frequency Quotas**: Enforces exact weekly lecture counts (e.g., *"Exactly 5 lectures of Mathematics per week"*).
* **Daily Dispersion Bounds**: Distributes sessions evenly across the week (e.g., max 1 or 2 lectures per day).
* **Dual Ingestion**: Accessible through both visual dropdown rule cards and conversational plain-text prompts (e.g., *"Schedule AI Lab for 2 hours on Thursday and give Prof. Sharma Friday off"*).

---

## 3. System Architecture & Tech Stack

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

## 4. Deep Module Seams (`/codebase-design`)

* **`TimetableSolverAdapter`**: Exposes `solve()`, `cancel()`, `getStatus()`. Hides BullMQ queueing, Redis worker communication, and CP-SAT Boolean satisfiability solving.
* **`ConstraintCompiler`**: Exposes `compile()` and `validateFeasibilityBounds()`. Parses HOD rules into SAT clauses while preventing RCE script vulnerabilities.
* **`ConflictAuditor`**: Exposes `auditMove()`. Performs sub-5ms client-side bitmask validation during drag-and-drop actions.
* **`DisruptionEngine`**: Exposes `resolveAbsence()`. Evaluates substitute faculty rosters and minimal-perturbation swaps during unexpected leave.
* **`TimetableExporterAdapter`**: Exposes `exportBatch(request: BatchExportRequest): Promise<ExportResult>`. Serializes multi-class schedules into paginated A4 landscape vector PDF wall charts, consolidated UTF-8 BOM CSV spreadsheets, and structured JSON feeds.

### 4.1 Multi-Class Batch Timetable Download Engine
ChronosAI includes a native multi-class export engine designed for collegiate administrative distribution:
1. **Multi-Page Vector PDF Wall Charts**: Generates a paginated, print-ready vector PDF containing one landscape page per academic cohort (e.g. `CSE-3A`, `CSE-3B`, `ECE-2A`, `AIML-3A`), complete with college crest, timeslots, room numbers, faculty codes, and official Dean signature blocks.
2. **Consolidated Master CSV / Excel**: A multi-class spreadsheet export formatted with UTF-8 BOM encoding for seamless Microsoft Excel imports.
3. **Single Cohort Export**: One-click download for targeted class distribution.
4. **Interactive Web Client**: Live responsive grid with Emil Kowalski spring micro-interactions, Lenis smooth scrolling, GSAP staggered reveal animations, and instant batch download triggers.

---

## 5. Repository Structure

```
minor project/
├── apps/
│   └── client/                      # React 19 + Vite 6 + TypeScript + Tailwind v4 Frontend
│       ├── src/
│       │   ├── components/          # Navbar, TelemetryHUD, PerspectiveTabs, MultiClassExportBar, TimetableGrid
│       │   ├── lib/                 # ConflictAuditor, ExportEngine, LenisScroll
│       │   ├── types/               # TypeScript domain interfaces
│       │   └── data/                # Multi-cohort baseline academic dataset
│       ├── package.json
│       └── vite.config.ts
├── exports/                         # Generated batch export artifacts
│   ├── ChronosAI_MultiClass_Timetable_WallCharts.pdf # Multi-page vector PDF (1 page per class)
│   ├── master_all_classes_timetable.csv             # Unified spreadsheet for all classes
│   ├── wall_charts_all_classes.html                 # Standalone printable wall charts
│   └── timetable_data.json                          # Machine-readable archive
├── generate_and_export_timetables.py # Standalone Python multi-class generator & batch export CLI
├── build.md                         # Detailed MERN + Vite + TypeScript build guide
├── GLOSSARY.md                      # Canonical domain language & ubiquitous glossary
├── README.md                        # This project documentation
├── ChronosAI_College_Timetable_Architecture_and_Engineering_Specification.pdf # Publication-grade vector PDF (359 KB)
├── docs/
│   └── adr/
│       ├── 0001-hybrid-cp-sat-neurosymbolic-engine.md
│       ├── 0002-discrete-timeslot-matrix-representation.md
│       ├── 0003-dynamic-constraint-policy-engine.md
│       └── 0004-multi-class-timetable-batch-export-engine.md
└── build_pdf/
    ├── generate_specification_pdf.py # Standalone PDF compiler using headless Chrome
    └── specification.html            # Print-styled HTML specification
```

---

## 6. Running the Multi-Class Generator & Frontend

### Option A: Standalone Python Batch Export (Instant CLI)
Generate conflict-free schedules across all cohorts and export PDFs, CSVs, and JSON with one command:
```bash
python generate_and_export_timetables.py
```

### Option B: Interactive Web Application (Vite + React 19)
Launch the interactive web client with live conflict HUD, perspective switcher, and batch export center:
```bash
cd apps/client
npm install
npm run dev
```

---

## 6. Project Specification PDF

A complete, 11-section publication-ready architectural specification PDF has been compiled for minor project submission and evaluation:

📄 **[ChronosAI_College_Timetable_Architecture_and_Engineering_Specification.pdf](./ChronosAI_College_Timetable_Architecture_and_Engineering_Specification.pdf)** *(359.2 KB)*

**Contents Include**:
1. Executive Summary & Problem Space
2. Ubiquitous Language & Domain Model
3. Algorithmic Architecture & Benchmark (CP-SAT vs Genetic Algorithms vs Tabu Search)
4. Exhaustive Mathematical Formulation (Decision Variables, Hard Invariants, Soft Objective Penalties)
5. Full-Stack MERN + Vite + TypeScript System Architecture
6. The Neuro-Symbolic AI Layer & Minimal-Perturbation Disruption Management
7. MongoDB Schema Architecture (Mongoose 8 + TypeScript with Compound Non-Overlap Indexes)
8. User Experience & Real-Time Conflict HUD Prototype
9. Verification Strategy, Benchmarks & Implementation Roadmap

---

## 7. License & Credits

Academic Minor Project — Designed and engineered for institutional academic operations excellence.
All rights reserved © 2026 ChronosAI Team.
