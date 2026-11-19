# ADR 0004: Parameterized Solver Payload & Microservice Decoupling

**Status**: ACCEPTED  
**Date**: 2026-11-19  
**Decision Makers**: ChronosAI Core Architecture Team  
**Consulted**: `/ask-matt` · `/codebase-design`  

---

## 1. Context & Problem Statement

In ChronosAI v1, timetable generation was coupled to a static Python script (`generate_and_export_timetables.py`) containing hardcoded discrete matrix dimensions (5 days $\times$ 8 timeslots), fixed course codes, and in-memory educator records.

To support arbitrary higher education institutions with:
- Differing weekly schedules (e.g. 5-day Mon–Fri vs 6-day Mon–Sat).
- Custom period lengths (30, 45, 50, or 60 minutes) and period counts (5 to 10 periods per day).
- Configurable tea and lunch breaks acting as non-teaching zones.
- Advanced pedagogical structures (Elective Baskets, Student Groups / Lab Batches).

The system must decide how the Python Google OR-Tools CP-SAT solver receives institutional data and constraints.

---

## 2. Options Considered

### Option 1: Python Worker Directly Queries MongoDB
- The Python solver worker connects to the MongoDB cluster using PyMongo/Motor and fetches `Institution`, `Cohort`, `Educator`, `Venue`, and `Offering` documents directly.
- *Pros*: Express gateway only passes an `institutionId` and `timetableId`.
- *Cons*: Tight coupling between the Python optimization engine and the MongoDB persistence schema; requires duplicate schema definition and maintenance in Python (Pydantic) and TypeScript (Mongoose); breaks hermetic testability (solver tests require a running database container); worker must handle tenant scoping logic.

### Option 2: Self-Contained Parameterized JSON Payload via `SolveRequestBuilder` (Selected)
- The Express API Gateway acts as the data compiler. A specialized service (`SolveRequestBuilder`) queries MongoDB within the authenticated tenant context, resolves all relational references, and serializes a complete, standalone `SolveRequestPayload` JSON object.
- The payload is dispatched to the Python solver via BullMQ / Redis message bus (or direct HTTP POST in local dev).
- The Python worker has **zero database dependencies** and **zero knowledge of MongoDB**. It receives a pure JSON input, executes CP-SAT, and returns a pure JSON result containing the session list or Minimal Unsatisfiable Subset (MUS).
- *Pros*: Complete architectural decoupling; Python worker functions as a pure mathematical microservice; enables instantaneous unit testing using mock JSON fixtures without any database running; eliminates tenant leakage risks inside the Python worker.
- *Cons*: Payload size is slightly larger (typically $50\text{–}200\text{kB}$ for a full university semester), easily handled by Redis memory.

---

## 3. Decision

We choose **Option 2: Self-Contained Parameterized JSON Payload via `SolveRequestBuilder`**.

### Key Rules:
1. **Zero Database Access in Solver**: The Python solver service must NOT import database drivers (`pymongo`, `motor`, etc.). It must interact purely via standard input/output JSON schemas.
2. **Dimension Parameterization**: The solver must dynamically construct decision variables over $D$ (dynamic days) and $P$ (dynamic periods per day) as provided in `payload.timeConfig`.
3. **Break Straddling Prevention**: Multi-hour sessions (duration $> 1$) must enforce consecutive timeslots while strictly verifying that no intermediate timeslot coincides with a defined break or exceeds day boundaries.

---

## 4. Consequences

### Positive
- The Python optimization engine can be tested, benchmarked, and containerized in total isolation from the web stack.
- The mathematical formulation is $100\%$ portable and can be updated or rewritten without altering backend database schemas.
- Express remains the single source of truth for business authorization and data assembly.

### Negative / Trade-Offs
- The Express API gateway must spend $\sim 10\text{ms}$ assembling the normalized payload before queue submission (negligible compared to a 3-second CP-SAT solve).
