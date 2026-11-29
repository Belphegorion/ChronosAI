# Component Consistency Audit - ChronosAI Frontend

> **Audit Document**: `docs/audit/frontend/05-component-consistency.md`  
> **Target Scope**: All UI components across Landing, Auth, Onboarding Wizard (Steps 1–8), Workspace, Export Center, and Settings  
> **Authority**: `DESIGN.md` §5 (Typography Scale & Layout Mechanics), §6 (Mobile Motion & Responsive Architecture), `GLOSSARY.md`  
> **Evaluation Mode**: AUDIT ONLY - Evidence-based measurement of UI fragmentation and canonical component recommendations.

---

## 1. Executive Summary: Component Fragmentation

Across the 44 client source files rendering UI in `apps/client/src`, ChronosAI exhibits high visual fidelity in isolated views, but suffers from **systemic component fragmentation** due to the absence of a shared primitive library (`components/ui/*`). Interactive primitives (buttons, inputs, tables, badges, dialogs, banners, and tabs) are hand-coded with bespoke Tailwind utility combinations in nearly every file, leading to discordant heights, conflicting corner radii, inconsistent touch padding, and divergent active states.

```
+-----------------------------------------------------------------------------------+
|                        COMPONENT FRAGMENTATION AT A GLANCE                        |
+------------------------------------+-----------------------+---------------------+
| Component Family                   | Disparate Variants    | Canonical Target    |
+------------------------------------+-----------------------+---------------------+
| Buttons                            | 7 distinct heights    | 3 standard tiers    |
|                                    | 4 distinct radii      | rounded-md (6px)    |
+------------------------------------+-----------------------+---------------------+
| Form Inputs & Selects              | 5 distinct heights    | 2 standard tiers    |
|                                    | text-xs to text-sm    | >=16px touch / 14px |
+------------------------------------+-----------------------+---------------------+
| Tables & Grids                     | 4 custom wrappers     | 1 responsive region |
+------------------------------------+-----------------------+---------------------+
| Badges, Chips & Status Beacons     | rounded-full vs rect  | rounded (4px)       |
+------------------------------------+-----------------------+---------------------+
| Dialogs, Modals & Drawers          | Centered vs Drawer    | BottomSheet (mob)   |
+------------------------------------+-----------------------+---------------------+
| Toasts & Banners                   | 4 inline alert types  | Unified alert/toast |
+------------------------------------+-----------------------+---------------------+
| Tabs & Segmented Switchers         | 4 distinct patterns   | Monotone segmented  |
+------------------------------------+-----------------------+---------------------+
```

---

## 2. Component Family Audits & Canonical Recommendations

### 2.1 Buttons (`<button>`)

Across 25 files containing 134 button instances, button styling diverges dramatically across routes:

#### Measured Variance
- **Heights**: 7 distinct heights: `h-12` (48px), `h-11` (44px), `min-h-[44px]`, `min-h-[42px]`, `min-h-[40px]`, `min-h-[38px]`, `min-h-[36px]`, and unconstrained padding-only (`py-1.5`, `py-1`).
- **Corner Radii**: Direct violation of `DESIGN.md` §5 (*"Interactive Buttons & Pills: rounded-md (6px). Strict ban on mixing round pill buttons with rectangular cards"*):
  - `rounded-lg` (8px): 26 instances (Landing, Auth, Wizard layout headers)
  - `rounded-md` (6px): 14 instances (Navbar, MultiClassExportBar, Workspace actions)
  - `rounded` (4px): 10 instances (Wizard Step 3 Cohorts inline add buttons)
  - `rounded-xl` (12px): 1 instance
- **Touch Targets**: 28 buttons lack mobile hit slop, dropping below 44×44px on coarse pointers (e.g. Navbar theme toggle buttons measuring 28×28px).
- **Tactile Feedback**: Only ~40% of buttons include `.tactile-button` (`:active` spring scale `0.97`); the remainder use standard opacity or no click feedback.

#### Variant Matrix

| Route / File | Current Variant Classes | Visual Appearance | Violation / Flaw |
| :--- | :--- | :--- | :--- |
| `LandingPage.tsx:78` | `h-12 px-6 rounded-lg bg-surface border-hairline` | Tall modern marketing button | Uses `rounded-lg` instead of canonical `rounded-md` |
| `LoginPage.tsx:128` | `w-full h-11 rounded-lg bg-cta-bg text-xs` | Auth submit block button | Sub-14px font (`text-xs`), `rounded-lg` |
| `Navbar.tsx:190` | `min-h-[36px] px-3 py-1.5 rounded-md bg-zinc-900` | Tactical navbar action | Fails 44px touch height on mobile |
| `MultiClassExportBar.tsx:44` | `min-h-[44px] sm:min-h-[36px] rounded-md` | Dual desktop/mobile height | Correct pattern! Missing in other screens |
| `Step3Cohorts.tsx:793` | `min-h-[38px] px-3 rounded bg-primary text-xs` | Squat industrial button | Sharp 4px corner (`rounded`), inconsistent 38px |
| `SettingsPage.tsx:443` | `px-4 py-2 rounded-lg bg-primary text-xs` | Settings save button | Unbounded height, `rounded-lg` |

#### Canonical Button System Recommendation (`DESIGN.md` §5)
```tsx
// Canonical Button Specification
// 1. Primary: High-contrast solid (Obsidian in light, Paper in dark)
// 2. Secondary: Hairline border with elevated hover
// 3. Ghost / Subtle: Transparent with subtle hover
// 4. Semantic / Alert: Gated amber/red with subdued backgrounds

const BUTTON_BASE = "tactile-button inline-flex items-center justify-center font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 disabled:opacity-50 disabled:pointer-events-none rounded-md";

const BUTTON_SIZES = {
  sm: "min-h-[36px] px-3 py-1.5 text-xs gap-1.5",
  md: "min-h-[44px] px-4 py-2 text-xs sm:text-sm gap-2", // Default (Mobile Touch Safe)
  lg: "min-h-[48px] px-6 py-2.5 text-sm gap-2.5"
};

const BUTTON_VARIANTS = {
  primary: "bg-primary text-canvas hover:opacity-90 shadow-xs",
  secondary: "border border-hairline bg-surface text-primary hover:bg-elevated hover:border-strong",
  ghost: "text-secondary hover:text-primary hover:bg-elevated",
  danger: "border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"
};
```

---

### 2.2 Form Inputs & Selects (`<input>`, `<select>`)

Across 14 files containing 69 form controls, form ergonomics diverge between authentication screens, onboarding wizard tables, and settings pages:

#### Measured Variance
- **Heights**: Auth pages use `h-11` (44px); Wizard Step 3 uses `min-h-[40px]`; Wizard Steps 4–7 use `min-h-[38px]`; Settings page uses `min-h-[32px]` for table rows and `min-h-[38px]` for headers; Workspace selector uses `min-h-[34px]`.
- **Typography & iOS Auto-Zoom Hazard**:
  - Auth inputs use `text-sm` (14px).
  - Wizard and Settings inputs use `text-xs` (12px) or `text-[11px]`.
  - **Critical Platform Defect**: On iOS Mobile Safari, tapping any `<input>` with `font-size < 16px` forces the browser to automatically zoom the page to 110–120%, breaking fixed navbars and forcing horizontal panning.
- **Corner Radii**:
  - `rounded-lg` (8px) in Auth pages (`LoginPage.tsx`, `SignupPage.tsx`) and Wizard Step 3 selects.
  - `rounded-md` (6px) in Settings general inputs.
  - `rounded` (4px) in Wizard table inputs (`Step4Venues.tsx`, `Step5Educators.tsx`).
- **Focus Indicators**: Inconsistent focus rings. Some inputs use `focus-visible:ring-2 focus-visible:ring-zinc-400`, others use `focus:border-primary`, and 12 inputs in `SettingsPage.tsx` use `focus:outline-none` with **zero visible focus ring**.

#### Canonical Input System Recommendation
```tsx
// Canonical Form Control Specification
// Mobile font-size MUST be >= 16px to prevent iOS auto-zoom, scaling to 13px/14px on desktop.

const INPUT_BASE = "w-full rounded-md border border-hairline bg-surface text-primary placeholder:text-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 disabled:opacity-50";

const INPUT_SIZES = {
  table: "min-h-[36px] sm:min-h-[32px] px-2.5 py-1 text-base sm:text-xs", // Touch-safe on mobile, compact on desktop
  standard: "min-h-[44px] px-3.5 py-2 text-base sm:text-sm"               // Standard form field
};
```

---

### 2.3 Tables & Data Grids

Data tables represent the operational core of ChronosAI. Currently, 4 separate custom table implementations exist across the application:

#### Measured Variance

| Surface | File:Line | Structure | Mobile Behavior | A11y Status |
| :--- | :--- | :--- | :--- | :--- |
| **Workspace Timetable** | `TimetableGrid.tsx:210` | Full 5-day grid with sticky timeslots | Dual-mode: segmented day switcher or horizontal scroll | `role="region"`, `aria-label`, excellent |
| **Wizard Data Grids** | `Step3Cohorts.tsx:750`<br>`Step4Venues.tsx:280`<br>`Step5Educators.tsx:230`<br>`Step6Offerings.tsx:500` | Native `<table>` with inline edit inputs | Table squashes or overflows; no card fallback | Missing `role="region"`, no horizontal scroll cue |
| **CSV Import Preview** | `CsvImportModal.tsx:180` | Native `<table>` in fixed modal | Overflow container with `overflow-x-auto` | Missing row headers (`scope="row"`) |
| **Settings Sub-tables** | `SettingsPage.tsx:640` | Native `<table>` inside `rounded-lg` card | Squeezes columns; breaks at <640px | Fails 44px tap target on delete/edit icons |

#### Defects & Friction
1. **Wizard Mobile Usability**: Editing cohorts or offerings on a phone (375px) requires horizontally scrolling a 6-column native table where input cells are 70px wide, leading to accidental touch zooms and frustrating data entry.
2. **Missing Card View Fallback**: `DESIGN.md` §6 specifies: *"Mobile: card layout fallback for tables, bottom sheets for dialogs"*. None of the Wizard steps implement the card fallback; all render raw desktop tables.

#### Canonical Table System Recommendation
- Enforce `<div className="overflow-x-auto rounded-lg border border-hairline" role="region" aria-label="..." tabIndex={0}>`.
- For mobile (<640px) in Wizard steps, implement responsive `@media (max-width: 639px)` card view where each row becomes an expandable entity card with labeled field rows.

---

### 2.4 Badges, Chips & Status Beacons

Badges communicate critical constraint states, department tags, and conflict statuses. 44 badge instances were audited:

#### Measured Variance
- **Geometry Divergence**: Direct breach of `DESIGN.md` §5 (*"Status Badges & Chips: rounded (4px). Strict ban on mixing round pill buttons with rectangular cards"*):
  - `rounded-full` (Pills): 18 instances (Navbar feasibility pill, Wizard step indicators, Landing proof chips)
  - `rounded` (4px Architectural): 22 instances (Timetable session room badges, telemetry tags)
  - `rounded-md` (6px): 4 instances (ClassSummaryCards department tags)
- **Typography**: Font sizes range from `text-[9px]` (23 instances), `text-[10px]` (95 instances), `text-[11px]` (170 instances), to `text-xs` (12px).
- **Semantics**:
  - Emerald badges signify 100% clash-free mathematical proof.
  - Amber badges signify 2-hour lab blocks or HOD rules.
  - Red badges signify educator/venue collisions.
  - However, Landing and Settings pages introduce arbitrary slate, blue, and purple chips with differing padding (`px-1.5 py-0.5` vs `px-2.5 py-1`).

#### Canonical Badge System Recommendation (`DESIGN.md` §5)
```tsx
// Canonical Badge Specification: Strict Architectural Precision (rounded 4px)
const BADGE_BASE = "inline-flex items-center font-mono font-medium rounded px-1.5 py-0.5 text-[11px] leading-none uppercase tracking-wider";

const BADGE_VARIANTS = {
  neutral: "border border-hairline bg-surface text-secondary",
  success: "border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  warning: "border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  danger:  "border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400",
  accent:  "border border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400"
};
```

---

### 2.5 Dialogs, Modals & Mobile Drawers

12 modal dialog surfaces exist across the client:

#### Measured Variance
- **MultiClassExportBar**: Implements dual presentation: centered modal on desktop (`max-w-xl`), sliding bottom-sheet drawer (`bottom-sheet-enter`) on mobile with drag handle. **This is the gold standard implementation.**
- **CsvImportModal**: Centered modal on all viewports (`max-w-2xl w-full mx-4`). On 375px mobile screens, the modal fills 94% of the viewport width and 85% of height, causing heavy internal scrolling and trapped gestures.
- **SolverExecutionModal**: Centered modal on all viewports.
- **SessionDetailModal** (`TimetableGrid.tsx`): Centered modal dialog.
- **Scroll Chaining**: `MultiClassExportBar` properly declares `overscroll-behavior: contain`. `CsvImportModal` and `SolverExecutionModal` lack overscroll containment, allowing the background page to bounce when scrolling within the dialog.

#### Canonical Dialog Recommendation
- Adopt a unified `ResponsiveDialog` component:
  - When `window.innerWidth < 640px` (or via CSS media query container), render as an accessible Bottom Sheet Drawer with handle, spring entry, `safe-area-inset-bottom` padding, and `overscroll-behavior: contain`.
  - When `>= 640px`, render as a centered architectural modal dialog (`rounded-xl border border-hairline bg-surface shadow-2xl`).
  - Strict keyboard trap (`Tab` cycling) and `Escape` key dismissal.

---

### 2.6 Toasts, Banners & Notifications

The application currently has **no unified toast or notification engine**:

#### Measured Variance
1. **Workspace Demo Sandbox Banner** (`WorkspacePage.tsx:714`):
   - Styled with saturated amber (`bg-amber-600 text-white dark:bg-amber-500`).
   - Sticky below navbar; does not dismiss automatically.
2. **Auth Form Error Banners** (`LoginPage.tsx:88`, `SignupPage.tsx:112`):
   - Red container `p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-400`.
3. **Wizard Autosave Indicator** (`WizardLayout.tsx:120`):
   - Tiny inline text `text-[11px] text-muted font-mono flex items-center gap-1`.
4. **Export Feedback**:
   - `MultiClassExportBar.tsx` shows inline progress spinner within buttons.

#### Canonical Notification Recommendation
- Install or wire canonical `Sonner` (via `/ask-sonner`) styled with ChronosAI monotone tokens (`rounded-md border border-hairline bg-surface text-primary shadow-lg font-mono`).
- Replace disparate inline alert blocks with a standardized `<Alert variant="error | warning | success | info">` component.

---

### 2.7 Tabs & Segmented Switchers

Four separate tab / segmented control styles exist in the codebase:

#### Measured Variance
1. **PerspectiveTabs** (`PerspectiveTabs.tsx:42`):
   - High-contrast segmented pill strip: `bg-elevated p-1 rounded-lg border border-hairline`.
   - Active tab: `bg-primary text-canvas shadow-xs`.
   - Inactive tab: `text-secondary hover:text-primary`.
2. **Timetable Mobile Day Switcher** (`TimetableGrid.tsx:340`):
   - 5-column grid: `grid grid-cols-5 p-1 rounded-lg bg-elevated border border-hairline`.
   - Active day: `bg-surface text-primary shadow-xs font-bold`.
3. **Settings Navigation** (`SettingsPage.tsx:320`):
   - Desktop: Left vertical stack (`space-y-1`).
   - Mobile: Horizontal scrolling row with `overflow-x-auto no-scrollbar`.
   - Active: `bg-elevated text-primary font-semibold border-l-2 border-primary` (desktop) vs bottom border (mobile).
4. **Navbar Theme Toggle** (`Navbar.tsx:140`):
   - 3 icon buttons in a rounded-lg container: `System`, `Light`, `Dark`.
   - Tiny 28×28px dimensions; active button uses `bg-surface text-primary shadow-xs`.

#### Canonical Segmented Control Recommendation
- Unify all tab groups under a single canonical `SegmentedControl` pattern:
  - Container: `inline-flex p-1 rounded-lg bg-elevated border border-hairline`.
  - Item: `tactile-button min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors`.
  - Active: `bg-surface text-primary shadow-xs dark:bg-surface dark:text-primary`.
  - Inactive: `text-muted hover:text-secondary`.

---

## 3. Finding Cards (Component Consistency)

### [Finding C-001] Component Variant Fragmentation Across Buttons & Form Inputs
- **Area**: Component Architecture & Design System
- **Severity**: P2 (Medium)
- **Effort**: M (2–3 hours)
- **Confidence**: 1.0 (Direct AST code measurement)
- **Location**: `apps/client/src/components/*`, `apps/client/src/pages/*`
- **Evidence**: 7 distinct button heights, 4 corner radii (`rounded`, `rounded-md`, `rounded-lg`, `rounded-xl`), and 5 input heights.
- **Problem**: Absence of a shared UI primitive library (`components/ui/*`) forces developers to hand-code bespoke utility classes for every button and input, resulting in inconsistent heights, misaligned baselines, and broken visual rhythm.
- **Impact**: Erodes user trust in an institutional-grade platform; creates maintenance debt.
- **Recommendation**: Create a lightweight canonical primitive directory `apps/client/src/components/ui/` containing: `Button.tsx`, `Input.tsx`, `Select.tsx`, `Badge.tsx`, and `Dialog.tsx`. Refactor existing screens to import these primitives.
- **Spec Reference**: `DESIGN.md` §0, §5.

---

### [Finding C-002] iOS Auto-Zoom Platform Vulnerability on Inputs
- **Area**: Mobile Usability & Platform Correctness
- **Severity**: P1 (High)
- **Effort**: S (1 hour)
- **Confidence**: 1.0 (Web standard / iOS Safari behavior)
- **Location**: `apps/client/src/components/wizard/steps/Step3Cohorts.tsx:770`, `Step4Venues.tsx:305`, `Step5Educators.tsx:213`, `Step6Offerings.tsx:298`, `pages/SettingsPage.tsx:437`
- **Evidence**: Over 50 `<input>` and `<select>` elements use `text-xs` (12px) or `text-[11px]`.
- **Problem**: When a user focuses an input with `font-size < 16px` on iOS Safari, the browser enforces an automatic page zoom. This breaks sticky navigation, causes horizontal scroll disorientation, and cannot be dismissed without manual two-finger pinch.
- **Impact**: Severe degradation of mobile onboarding wizard data entry on iPhones.
- **Recommendation**: Update input styles to use `text-base sm:text-xs` (16px font on mobile, 12px/13px on desktop viewports) or set `--font-input-mobile: 16px`.
- **Spec Reference**: `DESIGN.md` §6, `modern-web-guidance` form-factor adaptation.

---

### [Finding C-003] Wizard Data Tables Lack Mobile Card View Fallback
- **Area**: Responsiveness & Modern Web Guidance
- **Severity**: P1 (High)
- **Effort**: M (3–4 hours)
- **Confidence**: 1.0 (Visual verification in mobile viewport)
- **Location**: `apps/client/src/components/wizard/steps/Step3Cohorts.tsx`, `Step4Venues.tsx`, `Step5Educators.tsx`, `Step6Offerings.tsx`
- **Evidence**: Wizard steps render 5-to-7 column raw HTML tables on 375px mobile viewports without responsive card transposition.
- **Problem**: Table cells are compressed to ~60px width, clipping text and making inline input fields unusable on touchscreens. Violates `DESIGN.md` §6 explicit instruction: *"Mobile: card layout fallback for tables"*.
- **Impact**: Wizard data entry on phone screens is nearly impossible, failing the mobile-first acceptance criteria.
- **Recommendation**: Implement a responsive toggle or CSS grid card fallback: render `<div className="sm:hidden space-y-3">` with stacked entity cards on mobile, and the full `<table>` on `sm:` (>=640px).
- **Spec Reference**: `DESIGN.md` §6 (Triage Matrix).

---

### [Finding C-004] Modal Dialogs Lack Mobile Bottom-Sheet Transposition
- **Area**: Ergonomics & /mobile-motion
- **Severity**: P2 (Medium)
- **Effort**: M (2 hours)
- **Confidence**: 1.0 (Visual inspection)
- **Location**: `apps/client/src/components/wizard/CsvImportModal.tsx:140`, `apps/client/src/components/wizard/steps/SolverExecutionModal.tsx:80`
- **Evidence**: `CsvImportModal` and `SolverExecutionModal` render as centered desktop modals with `max-w-2xl` on mobile viewports, lacking bottom sheet sliding transitions and overscroll containment.
- **Problem**: Desktop modals centered on mobile screens are ergonomically hostile: primary action buttons sit near the top or middle of the screen, unreachable with one hand, and background gestures chain to page scrolling.
- **Impact**: Awkward mobile user flow during CSV import and solver execution.
- **Recommendation**: Abstract the proven `bottom-sheet-enter` pattern from `MultiClassExportBar.tsx` into a reusable `ModalOrDrawer` component that renders a Bottom Sheet on `< 640px` and a centered modal on `>= 640px`.
- **Spec Reference**: `DESIGN.md` §6, §8 (`dialog` & Overlay).

---

### [Finding C-005] Badge and Pill Geometry Inconsistency (Corner Radius Mixing)
- **Area**: Visual Polish & Anti-Slop Discipline
- **Severity**: P3 (Low)
- **Effort**: S (1 hour)
- **Confidence**: 1.0 (Code inspection)
- **Location**: `apps/client/src/components/Navbar.tsx:102`, `apps/client/src/components/TelemetryHUD.tsx`, `apps/client/src/pages/LandingPage.tsx`
- **Evidence**: 18 instances of `rounded-full` pills mixed directly alongside `rounded` (4px) architectural badges and `rounded-md` buttons.
- **Problem**: `DESIGN.md` §5 explicitly bans mixing round pill badges with rectangular industrial cards: *"Status Badges & Chips: rounded (4px). Strict ban on mixing round pill buttons with rectangular cards"*.
- **Impact**: Softens the precision industrial brutalist aesthetic into generic SaaS pill styling.
- **Recommendation**: Standardize all operational status badges to `rounded` (4px), reserving `rounded-full` exclusively for circular icon avatars or the single live telemetry beacon dot.
- **Spec Reference**: `DESIGN.md` §5.
