# ChronosAI — Finalized Architectural Zinc/Slate Monotone Design System
**Document**: `DESIGN.md`  
**Application**: ChronosAI Autonomous Collegiate Timetable & Disruption Operating System  
**Surface**: Administrative Workspace, Master Schedule Matrix, & Multi-Class Wall Chart Export Center  
**Target Environment**: React 19 + Vite 6 + TypeScript 5.7 + Tailwind CSS v4  
**Directives**: `/taste-skill` · `/modern-web-guidance` · `/impeccable` · `/emil-design-eng` · `/animate` · `/mobile-motion` · `/originkit` · `/lenis` · `/gsap-core`

---

## 0. Design Read & Brief Inference

> **Reading this as**: An institutional-grade Academic Operating System & Constraint Solver for college deans, department heads (HODs), and institutional registrars. Executed in a **Soft Architectural Zinc/Slate Monotone** aesthetic (inspired by architectural blueprints, modern engineering tools like Linear/Vercel/Raycast, and Swiss technical typography), replacing harsh stark OLED #000000 / #FFFFFF contrast with deep calming zincs (`#121215` / `#18181B`), soft paper white (`#FAFAFA`), subtle zinc hairlines (`#27272A` / `#E4E4E7`), and strict **Semantic-Only Color Gating**.

The interface treats academic scheduling not as a casual calendar, but as a **mission-critical constraint optimization system** powered by Google OR-Tools CP-SAT. Every pixel communicates mathematical truth, zero educator overlaps, room capacity invariant verification, and instantaneous publication-grade exports.

---

## 1. The Three Dials

```yaml
DESIGN_VARIANCE: 8      # Out-of-distribution: Asymmetric precision grids, technical telemetry HUD, tactile engineering controls.
MOTION_INTENSITY: 5     # Restrained, purposeful micro-physics: Emil Kowalski spring responses, bottom sheet transitions, zero gratuitous animation.
VISUAL_DENSITY: 6       # Tactical data cockpit: High-information density with generous tabular rhythm and instant visual hierarchy.
```

---

## 2. Operating Mode

- **Primary Mode: `Operate`**  
  The visitor is an academic authority (Dean, HOD, Timetable Incharge) completing high-consequence tasks: identifying teacher clashes, adjusting contiguous double-hour lab blocks, inspecting venue utilization, and downloading ratified multi-class PDF/Excel packages. Legibility, scanability, and predictable ergonomics outrank decorative expression.
- **Secondary Mode: `Persuade`**  
  The system commands collegiate authority and technical trust through real-time telemetry, mathematical optimality badges (0.0% gap), and vector-sharp A4 print typography.

---

## 3. Anti-Slop Discipline & Ban List (Zero Tolerances)

| Category | Banned Slop Pattern | ChronosAI System Implementation |
| :--- | :--- | :--- |
| **Coloring** | **Generic Rainbow Badges** (blue, cyan, purple, teal, emerald tags scattered on subjects/classes) | **100% Monochrome Foundation**: All classes, subjects, rooms, and faculty render in pure monochrome typographic hierarchy (bold monospace code + muted labels). |
| **Coloring** | **AI-Purple & Blue Button Glows** (neon borders, saturated shadows, gradient hero meshes) | **Zero Decorative Color**: Buttons are high-contrast monochrome (`zinc-900` on light mode, `zinc-100` on dark mode). Color is banned for decoration. |
| **Contrast** | **Harsh OLED #000000 Contrast** (harsh pure black against blinding pure white causes visual eye fatigue) | **Soft Architectural Zinc/Slate**: Deep calm zincs (`#121215` canvas, `#18181B` surface) and soft paper white (`#FAFAFA`). |
| **Typography** | **The Em-Dash (`—` and `–`)** (banned outright across all headlines, pills, copy, and badges per `/taste-skill` Section 9.G) | **Strict Hyphen-Only (`-`)**: Date/number ranges use standard hyphen `-`. Sentences use periods or commas. |
| **Typography** | **Eyebrows above every heading** (templated uppercase tracking micro-labels) | **Headings speak for themselves**: Dropped superfluous eyebrow clutter. |
| **Interaction** | **Ungated Mobile Hover** (hover states that stick on finger tap) | **Pointer Gating**: Hover effects gated strictly behind `@media (hover: hover) and (pointer: fine)`. |
| **Ergonomics** | **Tiny Tap Targets** (< 40px icon buttons on mobile screens) | **Mandatory 44×44px minimum touch targets** on mobile touchscreens via extended hit-slops and padding. |
| **Animation** | **`transition: all`** (causes layout thrashing and drops frames) | **Explicit properties only**: `transform`, `opacity`, `background-color`, `border-color`. |
| **Animation** | **`window.addEventListener('scroll')`** (jank-prone) | **Lenis Smooth Scroll** on desktop fine pointer; native touch compositor on mobile. |

---

## 4. Color Calibration & Semantic-Only Gating Rule

### The Core Law
> **The UI is 100% monochrome. Color is permitted ONLY to communicate critical operational states.**

1. **Crimson Red (`#EF4444` / `#DC2626`) — Hard Invariant Violations**:
   - Educator double-booking (faculty scheduled in two cohorts concurrently).
   - Venue collision (two classes assigned to the same room).
   - Applied as a sharp 1px border, 8-12% translucent background, and high-contrast red alert text.
2. **Amber (`#F59E0B` / `#D97706`) — Soft Constraint Warnings**:
   - Room capacity exceeding 90% threshold.
   - Non-contiguous lab alert when a double-hour practical is fragmented.
3. **Subtle Emerald Beacon (`#10B981`) — Solver Status Verification**:
   - Isolated 8px micro-dot in the header verifying `100% CLASH-FREE PROVEN`. Zero colored backgrounds.

---

## 5. Dual-Theme Architectural Token Scale (`index.css`)

```css
:root {
  /* Light Mode (Soft Paper & Deep Charcoal) */
  --bg-canvas: #FAFAFA;
  --bg-surface: #FFFFFF;
  --bg-elevated: #F4F4F5;
  --bg-subtle: #F4F4F5;

  --border-hairline: #E4E4E7;      /* Zinc 200 */
  --border-strong: #D4D4D8;        /* Zinc 300 */
  --border-focus: #18181B;         /* Zinc 900 */

  --text-primary: #18181B;         /* Zinc 900 (16.5:1 contrast) */
  --text-secondary: #52525B;       /* Zinc 600 */
  --text-muted: #71717A;           /* Zinc 500 */
  --text-faint: #A1A1AA;           /* Zinc 400 */

  --cta-bg: #18181B;
  --cta-text: #FAFAFA;
  --cta-hover: #27272A;

  /* Color Gated Semantics */
  --clash-text: #DC2626;
  --clash-bg: rgba(239, 68, 68, 0.08);
  --clash-border: rgba(239, 68, 68, 0.35);

  --warning-text: #D97706;
  --warning-bg: rgba(245, 158, 11, 0.08);
  --warning-border: rgba(245, 158, 11, 0.35);

  --status-emerald: #10B981;

  /* Emil Kowalski Springs & Micro-Physics */
  --ease-spring: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
  --duration-fast: 120ms;
  --duration-normal: 200ms;

  color-scheme: light dark;
}

.dark {
  /* Dark Mode (Deep Architectural Zinc & Paper) */
  --bg-canvas: #121215;            /* Deep warm zinc */
  --bg-surface: #16161A;
  --bg-elevated: #1E1E24;          /* Distinct elevated surface */
  --bg-subtle: #18181B;

  --border-hairline: #27272A;      /* Zinc 800 */
  --border-strong: #3F3F46;        /* Zinc 700 */
  --border-focus: #FAFAFA;         /* Soft paper white */

  --text-primary: #FAFAFA;         /* Soft paper white (14.8:1 contrast) */
  --text-secondary: #D4D4D8;       /* Zinc 300 */
  --text-muted: #A1A1AA;           /* Zinc 400 */
  --text-faint: #71717A;           /* Zinc 500 */

  --cta-bg: #F4F4F5;
  --cta-text: #18181B;
  --cta-hover: #FFFFFF;

  /* Color Gated Semantics */
  --clash-text: #F87171;
  --clash-bg: rgba(239, 68, 68, 0.12);
  --clash-border: rgba(239, 68, 68, 0.4);

  --warning-text: #FBBF24;
  --warning-bg: rgba(245, 158, 11, 0.12);
  --warning-border: rgba(245, 158, 11, 0.4);

  --status-emerald: #10B981;
}
```

---

## 6. Typography Scale & Layout Mechanics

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

## 7. OriginKit & Emil Kowalski Micro-Interactions

1. **OriginKit `charcoal-shuttle` Segmented Controls**:
   - Used for `PerspectiveTabs` and `CohortSelector`.
   - Continuous subtle zinc track with a sliding monochrome glass/solid block that glides under the chosen label with spring momentum.
2. **Emil Kowalski Tactile Button Press**:
   - Buttons scale to `0.97` on `:active` with `--ease-spring` (120ms).
3. **Natural Scale Entrances**:
   - Modals and drawers enter from `scale(0.96) translateY(6px)` to `1` (never `scale(0)`).
4. **Transition Precision**:
   - `transition: all` is **prohibited**. Every CSS transition explicitly specifies `transform`, `opacity`, `background-color`, or `border-color`.

---

## 8. Mobile-Motion & Responsive Architecture (`/mobile-motion`)

| Interface Element | Desktop Experience | Mobile Phone Adaptation | Action Code |
| :--- | :--- | :--- | :--- |
| **Multi-Class Export Modal** | Centered floating modal dialog (`max-w-xl`) | **Bottom Sheet Drawer** sliding up from bottom with drag handle, spring settle, and safe-area insets | **REPLACE** |
| **Timetable Matrix** | 6-column full weekly table | **Dual-Mode**: (1) Sticky Timeslot Column scrollable table, (2) Day-by-Day segmented stream switcher (`MON` · `TUE` · `WED` · `THU` · `FRI`) | **ADAPT / SIMPLIFY** |
| **Interactive Buttons** | Hover lift `translateY(-1px)` + color shift | Tap-down spring scale `scale(0.97)` on `:active` with min 44×44px hit target | **REPLACE** |
| **Telemetry HUD** | 5-column horizontal strip | Responsive 2-column + full-span grid with zero clipping | **SIMPLIFY** |
| **Perspective Switcher** | Inline flex tab group | Horizontal swipeable pill strip with scroll snap and safe touch padding | **ADAPT** |
| **HOD Rule Assistant** | Wide input bar with right button | Ergonomic stacked mobile bar with quick-fill prompt chips | **ADAPT** |

---

## 9. Modern Web Guidance Compliance Checklist

- [x] `<meta name="color-scheme" content="light dark">` in `index.html`.
- [x] Zero-FOUC inline theme initializer script in `index.html` head before CSS parse.
- [x] Persistent theme state in `localStorage` with `prefers-color-scheme` fallback.
- [x] Accessible 3-state theme switcher in `Navbar` (`System` / `Light` / `Dark`) with WCAG 2.5.5 hit targets.
- [x] Responsive table with `role="region"` and `tabindex="0"`.
- [x] Modal dialog with `overscroll-behavior: contain` preventing background scroll chaining.
- [x] Zero `transition: all` across the entire style hierarchy.
- [x] Zero em-dash characters (`—` and `–`) in visible typography.
