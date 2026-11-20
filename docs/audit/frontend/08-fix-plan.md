# Frontend Fix & Remediation Plan — ChronosAI

> **Audit Document**: `docs/audit/frontend/08-fix-plan.md`  
> **Target Scope**: Prioritized, sequenced remediation plan resolving all findings from `01-readability.md` through `07-metrics.md`  
> **Status**: PROPOSED — Awaiting explicit user approval (`"approved, fix"`) before modifying any source code.  
> **Governing Standards**: `DESIGN.md`, `GLOSSARY.md`, `/karpathy-guidelines`, WCAG 2.1 AA

---

## 1. Executive Implementation Phasing

The 28 findings identified during the comprehensive audit are organized into **four sequenced remediation batches**. Each batch is self-contained, testable, and engineered to eliminate architectural defects and platform hazards first, followed by accessibility, mobile ergonomics, and visual craft.

```
+-----------------------------------------------------------------------------------+
|                         SEQUENCED REMEDIATION BATCH ROADMAP                       |
+--------+---------------------------------------+-----------+---------+-----------+
| Batch  | Focus Area                            | Priority  | Effort  | Risk Level|
+--------+---------------------------------------+-----------+---------+-----------+
| **B1** | Critical Platform & Architectural Bugs| **P0/P1** | **S**   | Low       |
| **B2** | Accessibility & Readability Overhaul  | **P1/P2** | **M**   | Low       |
| **B3** | Mobile Ergonomics & Motion Polish     | **P1/P2** | **M**   | Medium    |
| **B4** | Design Craft, Anti-Slop & Tokens      | **P2/P3** | **M**   | Low       |
+--------+---------------------------------------+-----------+---------+-----------+
```

---

## 2. Batch 1: Critical Platform & Architectural Fixes (P0/P1 — Immediate)

### Task 1.1: Configure Express API Proxy in Vite Dev Server
- **Finding ID**: `A-001`
- **Priority**: P0 (Blocker)
- **Files Touched**: `apps/client/vite.config.ts`
- **Problem**: Vite dev server (:5174) has no proxy configured for `/api`. Relative network requests made by `api.ts` fail with HTML 404 responses from Vite, completely breaking authentication and live solver communication.
- **Implementation**:
  ```ts
  // apps/client/vite.config.ts
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        secure: false
      }
    }
  }
  ```
- **Acceptance Criteria**:
  - `fetch('/api/health')` from client browser returns `{ status: "ok" }` with HTTP 200.
  - Logging in or signing up successfully authenticates against the Express server.
- **Regression Risk**: None. Only affects local Vite dev server proxying.

---

### Task 1.2: Resolve Workspace Empty-State Trap & Unmounted Export Bar
- **Finding ID**: `W-001`
- **Priority**: P0 (Blocker)
- **Files Touched**: `apps/client/src/pages/WorkspacePage.tsx`
- **Problem**: Lines 926–948 render `<MultiClassExportBar>` and `<TimetableGrid>` inside a condition `timetables.length > 0`. In demo or offline simulation mode where `sessions` exist but `timetables` is empty, the user is permanently locked in the "No Timetable Generated Yet" card. Furthermore, clicking the Navbar "Export" button sets `isExportModalOpen(true)`, but because `<MultiClassExportBar>` is unmounted, the button does nothing.
- **Implementation**:
  - Condition grid and export bar rendering on `timetables.length > 0 || sessions.length > 0`.
  - Mount `<MultiClassExportBar>` outside the empty-state conditional branch, rendering it conditionally or keeping the modal accessible.
- **Acceptance Criteria**:
  - Entering `/app/demo` immediately renders the master timetable matrix and perspective tabs.
  - Clicking "Export" in the Navbar opens the Multi-Class Export Center immediately.
- **Regression Risk**: Low. Guarded by existing timetable snapshot tests.

---

### Task 1.3: Eliminate Mobile Horizontal Overflows in Navbar & Telemetry HUD
- **Finding ID**: `RES-001`, `RES-002`
- **Priority**: P1 (High)
- **Files Touched**: `apps/client/src/components/Navbar.tsx`, `apps/client/src/components/TelemetryHUD.tsx`, `apps/client/src/components/TimetableGrid.tsx`
- **Problem**: Navbar controls leak +21px on 375px screens and +77px on 320px screens. Telemetry HUD 5-column grid leaks +37px on 375px. Timetable table mode leaks +116px on iPad portrait (768px).
- **Implementation**:
  - In `Navbar.tsx`: Wrap actions in a responsive flex layout; collapse secondary text into icon-only tooltips on screens `< 640px`.
  - In `TelemetryHUD.tsx`: Transition from `grid-cols-5` to `grid-cols-2 sm:grid-cols-3 lg:grid-cols-5` on mobile.
  - In `TimetableGrid.tsx`: Wrap table mode in `<div className="overflow-x-auto w-full" role="region">`.
- **Acceptance Criteria**:
  - `document.documentElement.scrollWidth === window.innerWidth` across 320px, 375px, 390px, 768px viewports.
  - Zero horizontal page bounce on mobile devices.
- **Regression Risk**: Low. CSS layout changes with responsive breakpoints.

---

### Task 1.4: Eliminate iOS Input Auto-Zoom Hazard
- **Finding ID**: `C-002`, `R-004`
- **Priority**: P1 (High)
- **Files Touched**: `apps/client/src/components/wizard/steps/Step3Cohorts.tsx`, `Step4Venues.tsx`, `Step5Educators.tsx`, `Step6Offerings.tsx`, `pages/SettingsPage.tsx`
- **Problem**: 50+ inputs use `text-xs` (12px). iOS Safari forces viewport zoom on inputs with `font-size < 16px`.
- **Implementation**: Update input utility classes from `text-xs` to `text-base sm:text-xs`.
- **Acceptance Criteria**: Focusing any input or select field on iOS Safari does not zoom the viewport.
- **Regression Risk**: None. Preserves compact 12px layout on desktop (`sm:`).

---

## 3. Batch 2: Accessibility & Readability Overhaul (P1/P2 — Core Compliance)

### Task 2.1: Resolve Color Contrast Failures on Micro-Metadata
- **Finding ID**: `R-001`
- **Priority**: P1 (High)
- **Files Touched**: `apps/client/src/index.css`, `apps/client/src/components/HeroSolverSimulation.tsx`, `apps/client/src/components/TimetableGrid.tsx`
- **Problem**: 130 axe-core contrast violations where `.text-faint` (`#71717A`) against dark surface `#16161A` achieves only 3.73:1 contrast (below 4.5:1 threshold).
- **Implementation**:
  - Update `.dark --text-faint` from `#71717A` to `#A1A1AA` (Contrast ratio: 6.8:1 AAA).
  - Update `.dark --text-muted` from `#A1A1AA` to `#D4D4D8` (Contrast ratio: 11.4:1 AAA).
- **Acceptance Criteria**:
  - `axe-core` scan on dark mode routes reports **0 color-contrast violations**.
- **Regression Risk**: None. Improves legibility for all users under classroom lighting.

---

### Task 2.2: Semantic Landmark Structure & Heading Hierarchy
- **Finding ID**: `R-002`, `R-003`
- **Priority**: P1 (High)
- **Files Touched**: `apps/client/src/App.tsx`, `apps/client/src/components/Navbar.tsx`, `apps/client/src/pages/LandingPage.tsx`, `apps/client/src/pages/WorkspacePage.tsx`, `apps/client/src/components/wizard/WizardLayout.tsx`
- **Problem**: Missing `<main>` landmark across routes (209 axe violations); duplicate `<h1>` on Landing page; missing `<h1>` on Workspace.
- **Implementation**:
  - Wrap primary page content in `<main id="main-content" tabIndex={-1}>`.
  - Add accessible skip-to-content link: `<a href="#main-content" className="sr-only focus:not-sr-only">Skip to content</a>`.
  - Enforce single `<h1>` per route; demote secondary headers to `<h2>`/`<h3>`.
- **Acceptance Criteria**:
  - `axe-core` reports 0 `region` and 0 `landmark-one-main` violations.
  - Tapping `Tab` from cold load highlights the skip navigation link.
- **Regression Risk**: None. Purely semantic HTML structure improvements.

---

### Task 2.3: Systemic GLOSSARY.md Terminology Alignment
- **Finding ID**: `R-005`
- **Priority**: P2 (Medium)
- **Files Touched**: 18 files across `components/` and `pages/`
- **Problem**: 760 instances of banned terms (`clash`, `faculty`, `room`, `period`, `double-booking`, `batch`) vs canonical `GLOSSARY.md` terms (`conflict`, `educator`, `venue`, `session`, `collision`, `student group`).
- **Implementation**: Execute surgical string replacement for visible UI labels, table column headers, and telemetry counters:
  - `Clash Free` -> `Conflict Free`
  - `Teacher Clashes` -> `Educator Conflicts`
  - `Room Clashes` -> `Venue Conflicts`
  - `Room` -> `Venue`
  - `Faculty` -> `Educators`
  - `Period` -> `Session`
  - `Batch` -> `Student Group`
- **Acceptance Criteria**:
  - Zero banned terms in visible UI strings.
  - Automated regex scan confirms `0` glossary violations.
- **Regression Risk**: Low. Care taken not to touch backend API payloads or solver schema keys.

---

### Task 2.4: Eliminate Sub-12px Font Sprawl
- **Finding ID**: `R-004`, `TOK-001`
- **Priority**: P2 (Medium)
- **Files Touched**: `apps/client/src/components/TimetableGrid.tsx`, `apps/client/src/components/HeroSolverSimulation.tsx`, `apps/client/src/components/wizard/MiniTimeGridPreview.tsx`
- **Problem**: 288 instances of `text-[8px]`, `text-[9px]`, `text-[10px]`, and `text-[11px]`.
- **Implementation**:
  - Eliminate all `text-[8px]` and `text-[9px]` instances; replace with minimum 10px (`text-3xs`).
  - Introduce canonical Tailwind token `text-2xs` (11px / 0.6875rem) and `text-3xs` (10px / 0.625rem).
- **Acceptance Criteria**: Minimum font size across all rendered DOM nodes is `>= 10px`.
- **Regression Risk**: Check session cards in timetable grid to verify 10px text does not overflow card boundaries.

---

### Task 2.5: Truncation Protection & Monospace Numeral Tabulation
- **Finding ID**: `R-006`, `R-007`
- **Priority**: P2 (Medium)
- **Files Touched**: `apps/client/src/components/TimetableGrid.tsx`, `apps/client/src/components/TelemetryHUD.tsx`
- **Problem**: Long subject titles and venue badges clip without tooltips; telemetry numbers jitter during live solver updates.
- **Implementation**:
  - Add `title={fullText}` attributes on all truncated elements.
  - Add `tabular-nums` CSS utility to all metric gauges and timeslot headers.
- **Acceptance Criteria**: Hovering or long-pressing a truncated session card displays the full subject name and educator.
- **Regression Risk**: None.

---

## 4. Batch 3: Mobile Ergonomics & Motion Polish (P1/P2 — Interactive Craft)

### Task 3.1: Enforce Minimum 44×44px Touch Targets on Mobile
- **Finding ID**: `RES-003`
- **Priority**: P1 (High)
- **Files Touched**: `apps/client/src/components/Navbar.tsx`, `apps/client/src/components/wizard/steps/Step3Cohorts.tsx` through `Step6Offerings.tsx`, `apps/client/src/pages/SettingsPage.tsx`
- **Problem**: 215 interactive controls fail the WCAG 44×44px hit target requirement on mobile devices.
- **Implementation**:
  - Add touch target expansion padding (`min-h-[44px] min-w-[44px]` or pseudo-element hit-slop `before:absolute before:inset-[-8px]`).
  - Update action icon buttons from 28px/32px to 44px on coarse pointers via `@media (pointer: coarse)`.
- **Acceptance Criteria**:
  - Automated Playwright touch audit reports **0 touch target failures (<44px)**.
- **Regression Risk**: Inspect visual spacing to ensure touch-target expansion does not disrupt desktop table density.

---

### Task 3.2: Consolidate Navbar Theme Switcher
- **Finding ID**: `RES-003`, `C-001`
- **Priority**: P1 (High)
- **Files Touched**: `apps/client/src/components/Navbar.tsx`
- **Problem**: Three 28×28px buttons in a 2px-gap container cause constant miss-taps on mobile.
- **Implementation**:
  - Replace the 3-button segmented pill with a single accessible toggle button measuring **44×44px**.
  - Clicking cycles `System` -> `Light` -> `Dark` with clear icon and `aria-label="Toggle theme: currently dark"`.
- **Acceptance Criteria**:
  - Single 44×44px button with high contrast focus state.
  - Zero miss-taps on phone screens.
- **Regression Risk**: None.

---

### Task 3.3: Implement Responsive Card Fallback for Wizard Tables
- **Finding ID**: `C-003`, `RES-004`
- **Priority**: P1 (High)
- **Files Touched**: `apps/client/src/components/wizard/steps/Step3Cohorts.tsx`, `Step4Venues.tsx`, `Step5Educators.tsx`, `Step6Offerings.tsx`
- **Problem**: Wizard steps render 6-column native tables on 375px screens, squashing cells and breaking usability.
- **Implementation**:
  - Implement mobile card view: on `< 640px` (`sm:hidden`), render stacked entity cards with clear labeled fields and full-width action buttons.
  - Render desktop `<table>` on `>= 640px` (`hidden sm:table`).
- **Acceptance Criteria**:
  - Wizard data entry on 375px iPhone viewport uses ergonomic stacked cards with zero horizontal scrolling.
  - Desktop view remains a dense, productive tabular matrix.
- **Regression Risk**: Verify that state synchronization between card inputs and table inputs is identical.

---

### Task 3.4: Abstract ResponsiveDialog with Mobile Bottom-Sheet Transposition
- **Finding ID**: `C-004`, `RES-005`
- **Priority**: P2 (Medium)
- **Files Touched**: `apps/client/src/components/wizard/CsvImportModal.tsx`, `apps/client/src/components/wizard/steps/SolverExecutionModal.tsx`
- **Problem**: Modals render centered on mobile viewports without bottom sheet sliding transitions or gesture handles.
- **Implementation**:
  - Standardize `CsvImportModal` and `SolverExecutionModal` to use the `.bottom-sheet-enter` drawer pattern on `< 640px`.
  - Add drag handle bar, `overscroll-behavior: contain`, and `safe-area-inset-bottom` padding.
- **Acceptance Criteria**:
  - Opening CSV import or Solver modal on mobile displays a smooth sliding bottom sheet.
  - Background page does not bounce during modal scrolling.
- **Regression Risk**: Low.

---

### Task 3.5: Eliminate `transition-all` & Enforce Hardware Acceleration
- **Finding ID**: `MOT-001`, `MOT-002`
- **Priority**: P2 (Medium)
- **Files Touched**: `apps/client/src/pages/LandingPage.tsx`, `apps/client/src/components/Navbar.tsx`, `apps/client/src/components/TimetableGrid.tsx`
- **Problem**: 14 elements use `transition-all` or animate layout properties (`max-height`, `width`), risking frame drops on low-tier mobile hardware.
- **Implementation**:
  - Replace `transition-all` with explicit property transitions: `transition-transform`, `transition-colors`, `transition-opacity`.
  - Drive interactive drawer and accordion height animations via GSAP or Framer Motion with CSS `will-change: transform`.
- **Acceptance Criteria**:
  - Zero instances of `transition-all` in client codebase.
  - 60fps sustained animation under 4x CPU throttling in Chrome DevTools.
- **Regression Risk**: None. Improves GPU efficiency and battery life.

---

## 5. Batch 4: Design Craft, Anti-Slop & Token Discipline (P2/P3 — Polish)

### Task 4.1: Redesign Landing Page Proof Strip & FAQ Accordion
- **Finding ID**: `LOK-001`
- **Priority**: P2 (Medium)
- **Files Touched**: `apps/client/src/pages/LandingPage.tsx`
- **Problem**: The Proof Strip uses generic centered cards with emoji icons (`⚡`, `🛡️`), violating anti-slop discipline. FAQ uses raw `max-height` transitions without ARIA accordion semantics.
- **Implementation**:
  - Redesign Proof Strip as an asymmetric technical telemetry strip: 0.0% optimality gap badge, 50ms solve latency, verified zero clashes.
  - Upgrade FAQ to use semantic `<button aria-expanded="...">` with rotating chevron indicator and smooth CSS grid transition (`grid-template-rows: 0fr -> 1fr`).
- **Acceptance Criteria**:
  - Zero emoji icons in proof cards; replaced with Lucide technical icons (`Cpu`, `ShieldCheck`, `Layers`).
  - FAQ keyboard navigable with immediate spring response.
- **Regression Risk**: None.

---

### Task 4.2: Restyle Workspace Demo Sandbox Banner
- **Finding ID**: `LOK-003`
- **Priority**: P3 (Low)
- **Files Touched**: `apps/client/src/pages/WorkspacePage.tsx`
- **Problem**: Saturated amber banner (`bg-amber-600 text-white`) feels like a construction warning rather than mission control telemetry.
- **Implementation**:
  - Restyle banner to a restrained, high-contrast technical beacon: `border-b border-hairline bg-surface text-secondary` with a small amber pulse indicator and monospace TTL counter.
- **Acceptance Criteria**:
  - Banner integrates seamlessly with the dark/light monotone canvas without visual jarring.
- **Regression Risk**: None.

---

### Task 4.3: Unify Component Corner Radii
- **Finding ID**: `C-005`, `DESIGN.md` §5
- **Priority**: P3 (Low)
- **Files Touched**: `apps/client/src/components/Navbar.tsx`, `apps/client/src/components/TelemetryHUD.tsx`, `apps/client/src/pages/LandingPage.tsx`, `apps/client/src/components/wizard/WizardLayout.tsx`
- **Problem**: Mixing `rounded-full` pills alongside `rounded` (4px) architectural badges.
- **Implementation**:
  - Standardize all operational badges and chips to `rounded` (4px).
  - Standardize all buttons to `rounded-md` (6px).
  - Reserve `rounded-full` strictly for the live circular pulsing beacon dot.
- **Acceptance Criteria**: Visual scan across all screens confirms uniform architectural corner radii.
- **Regression Risk**: None.

---

### Task 4.4: Token System Consolidation & Cleanup
- **Finding ID**: `TOK-001`, `TOK-002`, `TOK-003`
- **Priority**: P3 (Low)
- **Files Touched**: `apps/client/src/index.css`, `apps/client/src/lib/exportEngine.ts`
- **Problem**: 566 arbitrary bracket classes; 30 hardcoded hex colors; CSS variable naming drift vs `DESIGN.md`.
- **Implementation**:
  - Add utility aliases in `index.css`: `text-2xs`, `text-3xs`, `h-touch`, `min-h-touch`.
  - Add CSS variable aliases in `index.css` mapping `--color-*` to `--bg-*` / `--text-*`.
  - Consolidate raw hex codes in `exportEngine.ts` into a top-level `PDF_PALETTE` dictionary.
- **Acceptance Criteria**:
  - Arbitrary bracket classes reduced by > 60%.
  - Zero unmapped raw hex strings in application logic.
- **Regression Risk**: None.

---

## 6. Verification & Regression Defense Matrix

| Batch | Automated Verification Command | Manual Inspection Checklist |
| :--- | :--- | :--- |
| **B1** | `npm --prefix apps/client run build`<br>`node audit-tmp/check_console.mjs` | Test login flow; verify Workspace loads timetables in `/app/demo`; inspect 320px viewport for horizontal overflow. |
| **B2** | `node audit-tmp/audit_runner.mjs` (axe scan)<br>`grep -rn "clash" apps/client/src` | Verify axe-core reports 0 color contrast and 0 landmark violations; verify GLOSSARY term compliance. |
| **B3** | Playwright touch target audit script<br>`node audit-tmp/measure_vitals.mjs` | Verify all buttons on 375px iPhone are >= 44×44px; verify bottom sheet drawer on mobile modals. |
| **B4** | Visual diff against `DESIGN.md`<br>`git diff --stat` | Verify landing page proof strip craft; verify zero emoji icons; verify uniform 6px button radii. |
