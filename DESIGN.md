# ChronosAI - Design System Architecture Specification
**Document**: `DESIGN.md`  
**Application**: ChronosAI Autonomous Collegiate Timetable & Disruption Operating System  
**Surface**: Administrative Workspace, Master Schedule Matrix, & Multi-Class Wall Chart Export Center  
**Target Environment**: React 19 + Vite 6 + TypeScript 5.7 + Tailwind CSS v4  

---

## 0. Design Read & Brief Inference

> **Reading this as**: An institutional-grade Academic Operating System & Constraint Solver for college deans, department heads (HODs), and faculty coordinators, styled with **Precision Industrial Brutalism and Swiss Technical Data Typography** (Mission Control aesthetic), strictly rejecting generic AI slop, dark mesh gradients, low-contrast text, and cookie-cutter cards.

The interface treats academic scheduling not as a casual calendar, but as a **mission-critical constraint optimization system** powered by Google OR-Tools CP-SAT. Every pixel communicates mathematical truth, zero educator overlaps, room capacity invariant verification, and instantaneous publication-grade exports.

---

## 1. The Three Dials

```yaml
DESIGN_VARIANCE: 8      # Out-of-distribution: Asymmetric precision grids, technical telemetry HUD, tactile engineering controls.
MOTION_INTENSITY: 6     # Restrained, purposeful micro-physics: Emil Kowalski spring responses, bottom sheet transitions, zero gratuitous animation.
VISUAL_DENSITY: 6       # Tactical data cockpit: High-information density with generous tabular rhythm and instant visual hierarchy.
```

---

## 2. Operating Mode

- **Primary Mode: `Operate`**  
  The visitor is an academic authority (Dean, HOD, Timetable Incharge) completing high-consequence tasks: identifying teacher clashes, adjusting contiguous double-hour lab blocks, inspecting venue utilization, and downloading ratified multi-class PDF/Excel packages. Legibility, scanability, and predictable ergonomics outrank decorative expression.
- **Secondary Mode: `Persuade`**  
  The system commands collegiate authority and technical trust through real-time telemetry, mathematical optimality badges (0.0% gap), and vector-sharp A4 print typography.

---

## 3. Anti-Slop Discipline & Ban List

To maintain the highest level of craft, the following industry and AI defaults are **strictly forbidden**:

| Slop Pattern | Why It Is Banned | ChronosAI System Solution |
| :--- | :--- | :--- |
| **Generic AI Purple Gradients** | Saturated purple/pink glows scream generic LLM output and lack collegiate authority. | Single high-contrast **Technical Cobalt Blue (`#2563EB` / `#3B82F6`)** accent against deep Zinc/Obsidian neutral canvas. |
| **Dark Mesh Hero Slop** | Blurry, centered radial gradient blobs waste viewport real estate and look unrendered. | Crisp, functional **Grid Matrix & Hairline Borders (`#27272A`)** with structured mission-control telemetry. |
| **Low-Contrast "Gray on Dark" Text** | Unreadable text (`#52525B` body copy) violates WCAG AA and fails under classroom lighting. | High-contrast hierarchy: Primary Text `#FAFAFA`, Secondary `#D4D4D8`, Muted `#A1A1AA` (Contrast ratio > 5.5:1). |
| **Floating Decorative Blobs** | Distracts from timetable data, causes GPU churn on mobile devices, and drains battery. | Pure CSS hardware-accelerated state transitions (`transform`, `opacity`) anchored to interactive triggers. |
| **Symmetric 3-Card Slop** | Equal-width generic marketing cards with meaningless icons. | **Asymmetric Data Architecture**: 5-metric Telemetry HUD, Dual-Mode Timetable Grid, and Tabular Roster Matrix. |
| **Ungated Mobile Hover** | Hover states that "stick" on finger tap, requiring double-taps or leaving phantom tooltips. | Strict hover gating via `@media (hover: hover) and (pointer: fine)` with immediate `:active` spring press on mobile. |
| **Tiny Tap Targets** | 24px icon buttons impossible to press accurately on mobile touchscreens. | Mandatory **minimum 44×44px hit targets** for touch via padding and extended hit-slops. |
| **Viewport Overflow & Chaining** | Uncontained modals that allow the underlying page to bounce during scrolling. | Native `overscroll-behavior: contain` and responsive Bottom-Sheet drawer pattern for mobile. |

---

## 4. Color Token Architecture

The palette is engineered around high-contrast deep neutrals with clear semantic status beacons:

```css
:root {
  /* Canvas & Foundations */
  --color-canvas-base: #09090B;        /* Obsidian Void */
  --color-canvas-subtle: #121215;      /* Recessed Surface */
  --color-surface-card: #18181B;       /* Elevated Module */
  --color-surface-hover: #222226;      /* Active Element */
  --color-border-hairline: #27272A;    /* Structural Hairline */
  --color-border-strong: #3F3F46;      /* Focused Element Hairline */

  /* Text & Typographic Contrast */
  --color-text-primary: #FAFAFA;       /* Pure Contrast White (16.2:1) */
  --color-text-secondary: #D4D4D8;     /* High-legibility Gray (11.4:1) */
  --color-text-muted: #A1A1AA;         /* Context Labels (7.1:1) */
  --color-text-tertiary: #71717A;      /* Monospace Metadata (4.6:1 WCAG AA) */

  /* Semantic Beacons */
  --color-accent-cobalt: #2563EB;      /* Primary Action & Active Tab */
  --color-accent-cobalt-glow: #3B82F6; /* Hover Accent & Focus Ring */
  --color-status-success: #10B981;     /* 100% Conflict-Free Invariant */
  --color-status-warning: #F59E0B;     /* Contiguous 2-Hr Practical Lab / HOD Rule */
  --color-status-danger: #EF4444;      /* Educator/Room Double-Booking Collision */
  --color-status-purple: #A855F7;      /* Venue / Capacity Allocation */
}
```

---

## 5. Typography Scale & Layout Mechanics

- **Display & Interface Font**: `Plus Jakarta Sans`, `-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, sans-serif.
  - Headlines: Bold, tracking-tight (`tracking-[-0.02em]`), `text-wrap: balance` to eliminate awkward line breaks.
  - Body & Micro-Copy: High-contrast, `text-wrap: pretty` to prevent typographic orphans.
- **Tabular Data & Telemetry Font**: `JetBrains Mono`, `Consolas`, monospace.
  - Used for: Timeslot periods (`09:00 - 10:00`), course codes (`CS301`), room anchors (`LH-101`), student headcounts (`64 Students`), and conflict IDs.
- **Corner Radius Scale**: Uniform, architectural precision:
  - Containers / Dialogs: `rounded-xl` (12px)
  - Cards & HUD Modules: `rounded-lg` (8px)
  - Interactive Buttons & Pills: `rounded-md` (6px)
  - Status Badges & Chips: `rounded` (4px)
  - Strict ban on mixing round pill buttons with rectangular cards.

---

## 6. Mobile Motion & Responsive Architecture (`/mobile-motion`)

Mobile screens (375px–430px) require fundamentally different interaction models than 16:9 desktop monitors:

### Triage Matrix

| Interface Element | Desktop Experience | Mobile Phone Adaptation | Action Code |
| :--- | :--- | :--- | :--- |
| **Multi-Class Export Modal** | Centered floating modal dialog (`max-w-xl`) | **Bottom Sheet Drawer** sliding up from bottom with drag handle, spring settle, and safe-area insets | **REPLACE** |
| **Timetable Matrix** | 6-column full weekly table | **Dual-Mode**: (1) Sticky Timeslot Column scrollable table, (2) Day-by-Day segmented stream switcher (`MON` · `TUE` · `WED` · `THU` · `FRI`) | **ADAPT / SIMPLIFY** |
| **Interactive Buttons** | Hover lift `translateY(-1px)` + color shift | Tap-down spring scale `scale(0.97)` on `:active` with min 44×44px hit target | **REPLACE** |
| **Telemetry HUD** | 5-column horizontal strip | Responsive 2-column + full-span grid with zero clipping | **SIMPLIFY** |
| **Perspective Switcher** | Inline flex tab group | Horizontal swipeable pill strip with scroll snap and safe touch padding | **ADAPT** |
| **HOD Rule Assistant** | Wide input bar with right button | Ergonomic stacked mobile bar with quick-fill prompt chips | **ADAPT** |

### Mobile Motion Invariants
1. **Pointer Gating**: Hover effects are enclosed in `@media (hover: hover) and (pointer: fine)`. Touch devices receive instant active feedback with zero sticky styling.
2. **Spring Easing Curves**:
   - Bottom Sheet Drawer: `cubic-bezier(0.32, 0.72, 0, 1)` (duration: 250ms).
   - Tactile Button Press: `cubic-bezier(0.16, 1, 0.3, 1)` (duration: 120ms).
3. **Dynamic Viewports**: Full-height overlays use `100dvh` / `100svh` to avoid iOS Safari address bar jumps.
4. **Hardware Acceleration**: Only `transform` and `opacity` are transitioned. No animating `height`, `width`, or `top`.
5. **Reduced Motion**: Full fallback to immediate opacity transitions when `prefers-reduced-motion: reduce` is enabled.

---

## 7. Component Specifications

### 7.1 Navbar
- **Institutional Bar**: Sticky `top-0`, z-index 40, `backdrop-blur-md` over `#09090B/90`.
- **Telemetry Feasibility Pill**: Live pulse beacon indicating `100% CLASH-FREE PROVEN` (Emerald) or `CONFLICT DETECTED` (Crimson).
- **Actions**:
  - `Re-Solve`: Triggers OR-Tools CP-SAT simulation with spinner feedback and metric punch animation.
  - `Download Timetables`: Opens the Multi-Class Export Center (Modal on desktop, Bottom Sheet on mobile).

### 7.2 Telemetry HUD
- Five high-precision operational gauges:
  1. **Target Classes**: Count of active cohorts with department tags (`[CSE, ECE, AI/ML]`).
  2. **Weekly Sessions**: Total assigned periods with 100% curriculum quota indicator.
  3. **Teacher Clashes**: Verified 0 collisions (mathematical invariant).
  4. **Room Clashes**: Venue overlap counter across all lecture halls and specialized labs.
  5. **HOD Constraints**: Active SAT constraints (e.g. contiguous 2-hr double labs).

### 7.3 MultiClassExportBar & Export Center
- **In-Page Strip**: Direct 1-tap download triggers for:
  - All Classes Vector PDF Wall Charts (1 page per cohort, A4 landscape, official signatures).
  - Master Excel Spreadsheet (.CSV with UTF-8 BOM).
  - Single Active Cohort CSV.
- **Export Center Dialog/Drawer**:
  - Desktop: Centered modal with keyboard `Esc` dismiss and backdrop click.
  - Mobile: Smooth Bottom Sheet Drawer with handle indicator and touch-optimized action cards.

### 7.4 PerspectiveTabs
- Supports 4 operational views:
  1. `COHORT`: Focus on a single student section (e.g., CSE-3A) with quick cohort pills.
  2. `MASTER`: Full institutional matrix rendering all cohorts concurrently.
  3. `EDUCATOR`: Faculty-centric timetable showing individual professor teaching loads.
  4. `VENUE`: Lecture hall & laboratory occupancy heatmap.

### 7.5 TimetableGrid
- **Desktop**: Full 5-day matrix with sticky Timeslot column and 13:00 Lunch Recess divider.
- **Mobile Responsive View**: Segmented Day Switcher (`MON` · `TUE` · `WED` · `THU` · `FRI`) allowing instant vertical reading on phone screens without lateral scrolling disorientation, with a toggle to switch to horizontal sticky-table mode.
- **Session Cards**: High-contrast course code, subject name, professor, venue badge, and special 2-Hr Lab styling with connecting contiguous visual block.

### 7.6 ClassSummaryCards
- Roster cards providing at-a-glance enrollment, base venue, weekly load (Lectures + Practicals), and direct CSV download per class.

### 7.7 HODRuleAssistant
- Conversational rule injection powered by AI natural language parser.
- Includes quick-prompt suggestion chips for rapid mobile rule entry.
- Tactile toggle switches to activate or deactivate constraints in real-time.

---

## 8. Modern Web Guidance Compliance

- **`dialog` & Overlay**: Uses proper overlay containment, `overscroll-behavior: contain` on modal and backdrop to prevent page scroll chaining, and pointer-event safe dismissal.
- **`responsive-table`**: Table wrapper configured with `role="region"`, `tabindex="0"`, `aria-label="Academic Timetable Matrix"`, and sticky column headers.
- **`form-factor-adaptation`**: All interactive controls satisfy `>= 44×44px` touch targets on `pointer: coarse`, labels wrap safely with `overflow-wrap: break-word`, and viewport uses `viewport-fit=cover` with `env(safe-area-inset-*)`.
- **Typography**: Headings styled with `text-wrap: balance` and body copy with `text-wrap: pretty`.
