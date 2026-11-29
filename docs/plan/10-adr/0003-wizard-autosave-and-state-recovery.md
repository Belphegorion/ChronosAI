# ADR 0003: Onboarding Wizard Autosave & State Recovery Architecture

**Status**: ACCEPTED  
**Date**: 2026-11-19  
**Decision Makers**: ChronosAI Core Architecture Team  
**Consulted**: `/ask-matt` · `/taste-skill` · `/emil-design-eng`  

---

## 1. Context & Problem Statement

Configuring a university academic structure in the Onboarding Wizard involves entering extensive datasets across 8 complex steps:
- Department hierarchy and student cohorts (Step 3).
- Venue capacities and specialized equipment tags (Step 4).
- Faculty availability and qualified course mappings (Step 5).
- Curricular course offerings, L-T-P hours, and consecutive block constraints (Step 6).

If an administrator accidentally closes the browser tab, refreshes the page, or experiences temporary network disruption, losing in-progress data destroys trust and results in high drop-off rates. An autosave and state recovery mechanism is mandatory.

---

## 2. Options Considered

### Option 1: Explicit "Save & Next" Only
- State is held in React component memory until the user clicks "Next".
- *Pros*: Simple implementation; zero intermediate server requests.
- *Cons*: High risk of data loss. Any accidental tab closure or browser crash wipes uncommitted entries.

### Option 2: Pure Client-Side `localStorage` Persistence
- Every keystroke writes to browser `localStorage`. Data is only transmitted to the server when completing the entire wizard.
- *Pros*: Zero server write overhead during data entry.
- *Cons*: User cannot switch from desktop to laptop without starting over; server cannot execute real-time feasibility checks or background entity validation; browser storage limits can truncate large batches.

### Option 3: Debounced Server-Side Autosave with LocalStorage Fail-Safe (Selected)
- Input state is tracked in React Hook Form / Zustand.
- Field modifications are debounced by $800\text{ms}$ and sent to `PATCH /api/onboarding/step/:stepIndex`.
- The server validates the partial step payload and stores it in `institution.onboarding.draftData`.
- An immediate ($0\text{ms}$) write to `localStorage` acts as a fail-safe offline cache if network connectivity drops.
- A `window.addEventListener('beforeunload')` handler warns the user if an autosave request is currently in flight.
- Re-entering the wizard automatically fetches the latest saved draft from the server, allowing seamless resumption across any device.

---

## 3. Decision

We choose **Option 3: Debounced Server-Side Autosave with LocalStorage Fail-Safe**.

### Implementation Rules:
1. **Debounce Interval**: Fixed at $800\text{ms}$ from the last user interaction to avoid excessive database writes.
2. **Visual Status Indicator**: An unobtrusive, accessible status pill in the wizard header displays:
   - `SAVING...` (subtle pulse while network request is active).
   - `ALL CHANGES SAVED` (calm monochrome text).
   - `OFFLINE - SAVED LOCALLY` (if server request fails; automatically retries upon reconnection).
3. **Draft Schema Separation**: Draft entries are stored in a flexible schema (`draftData`) so partial or incomplete rows (e.g. an educator without an email yet) can be saved without violating final relational invariants.

---

## 4. Consequences

### Positive
- Absolute zero data loss for university administrators.
- Administrators can close their laptop mid-setup and resume exactly where they left off from another computer.
- Server maintains live visibility into onboarding drop-off points and common validation stumbling blocks.

### Negative / Trade-Offs
- Generates periodic PATCH traffic to the Express API gateway (mitigated by the 800ms debounce window).
- Requires draft data cleanup when onboarding completes.
