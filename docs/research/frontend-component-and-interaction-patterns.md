# Frontend Component & Interaction Research Report
## OriginKit & React Bits Integration for ChronosAI Precision Cockpit

> **Research Document**: `docs/research/frontend-component-and-interaction-patterns.md`  
> **Routed via**: `/ask-matt` (Main flow: Research & Module Seam Design)  
> **Target Framework**: React 19 + TypeScript 5.7 + Tailwind CSS v4 + Framer Motion  
> **Governing Standards**: `DESIGN.md`, `GLOSSARY.md`, WCAG 2.1 AA, `/taste-skill`, `/emil-design-eng`  
> **Authority**: Evaluation and architectural specification for UI primitives, interaction libraries, and platform defenses.

---

## 1. Architectural Routing via `/ask-matt`

Applying the `/ask-matt` flow router to our frontend remediation task establishes a structured, modular pathway from research to implementation:

```mermaid
graph TD
    A["/ask-matt Workflow Router"] --> B["1. /research: OriginKit & React Bits Evaluation"]
    A --> C["2. /codebase-design: Deep Primitive Abstraction (components/ui/*)"]
    A --> D["3. /domain-modeling: GLOSSARY.md Strict Term Mapping"]
    B --> E["Component Specifications & Prototype Benchmarks"]
    C --> F["Thin Feature Seams: Pages consume typed primitives, not raw Tailwind"]
    D --> G["Automated UI Label Scans & Zero-Drift Guarantee"]
    E --> H["Phase Gate: User Review & Approval -> Sequenced Implementation"]
    F --> H
    G --> H
```

### 1.1 Seam Design & Deep Modules (`/codebase-design`)
- **Current Architectural Defect**: Feature files (e.g. `Step3Cohorts.tsx`, `WorkspacePage.tsx`) directly declare hundreds of bespoke Tailwind classes (`min-h-[38px]`, `text-[11px]`, `rounded-md`, `border-hairline`), coupling presentation, platform responsiveness, and business logic.
- **Deep Primitive Interface**:
  - Encapsulate all styling, iOS zoom defenses, touch targets, and spring physics behind deep, compact UI primitives in `apps/client/src/components/ui/`:
    - `Button.tsx`: Handles `sm`/`md`/`lg` sizes, variants, 44px touch slop on mobile, and Emil Kowalski `:active` spring scaling.
    - `Input.tsx` & `Select.tsx`: Enforce `text-base sm:text-xs` (preventing iOS auto-zoom) and visible focus rings.
    - `Badge.tsx`: Strictly renders 4px architectural radii (`rounded`) with semantic status borders.
    - `SegmentedControl.tsx`: Abstracted from OriginKit `charcoal-shuttle` for high-precision views.
    - `SpotlightCard.tsx`: Abstracted from React Bits with mandatory pointer-capability gating.
    - `ResponsiveDialog.tsx`: Automatically renders a sliding Bottom Sheet Drawer on mobile (`<640px`) and an accessible centered modal dialog on desktop (`>=640px`).

---

## 2. OriginKit Component Evaluation & Adaptation

OriginKit provides curated, high-craft interactive components. We evaluated the OriginKit registry against ChronosAI's **Precision Industrial Brutalist** aesthetic:

### 2.1 Evaluated Component: `charcoal-shuttle`
- **Catalog**: Functional (Tabs & Selectors)
- **Description**: A segmented control on a near-black track: a clear glass block glides and resizes under the chosen label, with a faint dot grid showing through it.
- **Evaluation for ChronosAI**:
  - **Fit**: **High (9.5/10)**. Matches the Mission Control aesthetic perfectly. Replaces the fragmented tab implementations in `PerspectiveTabs.tsx` and the mobile Day Switcher in `TimetableGrid.tsx`.
  - **Performance**: High. Does not re-render DOM nodes per frame; uses Framer Motion `motionValue` with GPU transforms.
  - **Adaptation Requirements**:
    1. Strip Framer canvas dependency and bind to standard React + Tailwind.
    2. Support light and dark modes (pure Zinc/Paper in light, Obsidian/Zinc in dark).
    3. Ensure minimum 44px touch height on mobile screens while maintaining compact 36px height on desktop.

```tsx
// Adapted ChronosAI Segmented Control (OriginKit charcoal-shuttle pattern)
interface SegmentedControlProps<T extends string> {
  options: { id: T; label: string; badge?: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}
```

### 2.2 Evaluated Component: `selenite-chips`
- **Catalog**: Functional (Tabs & Selectors)
- **Description**: Choice chips on a dark canvas where selection smoothly widens the chip, brings in an accent border, and displays an indicator.
- **Evaluation for ChronosAI**:
  - **Fit**: **High (9.0/10)**. Ideal for the HOD Rule Assistant quick-prompt suggestions (`HODRuleAssistant.tsx`) and Cohort filter pills in `PerspectiveTabs.tsx`.
  - **Adaptation**: Replace `rounded-full` pill styling with `DESIGN.md` §5 `rounded` (4px) architectural badges.

### 2.3 Evaluated Component: `status-dot-picker`
- **Catalog**: Functional (Core)
- **Description**: A presence status dot that gracefully expands to reveal detailed status metadata.
- **Evaluation for ChronosAI**:
  - **Fit**: **High (8.5/10)**. Ideal for the live solver feasibility beacon in `Navbar.tsx` (pulsing emerald for `100% CONFLICT-FREE PROVEN`, amber for `HEURISTIC SUB-OPTIMAL`, crimson for `SOLVER CONFLICT`).

---

## 3. React Bits Component Evaluation & Adaptation

React Bits patterns provide focused, lightweight animation primitives. We evaluated key React Bits patterns for ChronosAI:

### 3.1 Spotlight Card Pattern (`SpotlightCard`)
- **Pattern**: A cursor-following radial light that tracks mouse position across the card surface, illuminating hairline borders and subtle dark surfaces.
- **Fit for ChronosAI**: **Exceptional**. Elevates `ClassSummaryCards.tsx` and landing page feature plinths from flat boxes to high-end mission control instrumentation.
- **Mandatory Invariant (User Global Rules)**:
  > **Pointer Capability Gating**: Must evaluate `window.matchMedia('(hover: hover) and (pointer: fine)').matches`. If false (touchscreens/tablets), pointer listeners must be skipped and spotlight opacity forced to 0 to prevent stuck spotlight circles on touchscreens and avoid layout thrashing during touch scrolling.
  > **Prohibition of CSS `transition: transform`**: Never attach CSS classes with `transition: transform` or `transition: all` to DOM nodes whose transforms are concurrently driven by Framer Motion.

```tsx
// Optimized React Bits SpotlightCard with Mandatory Pointer Gating
import React, { useRef, useEffect, useState } from 'react';

interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  spotlightColor?: string;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  spotlightColor = 'rgba(37, 99, 235, 0.15)', // Technical Cobalt Glow
  ...props
}) => {
  const divRef = useRef<HTMLDivElement>(null);
  const [isFinePointer, setIsFinePointer] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(hover: hover) and (pointer: fine)');
    setIsFinePointer(media.matches);
    const handler = (e: MediaQueryListEvent) => setIsFinePointer(e.matches);
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isFinePointer || !divRef.current) return;
    const rect = divRef.current.getBoundingClientRect();
    divRef.current.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
    divRef.current.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
  };

  return (
    <div
      ref={divRef}
      onMouseMove={handleMouseMove}
      className={`group relative overflow-hidden rounded-lg border border-hairline bg-surface p-5 transition-colors ${className}`}
      {...props}
    >
      {isFinePointer && (
        <div
          className="pointer-events-none absolute -inset-px opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background: `radial-gradient(400px circle at var(--mouse-x, 0px) var(--mouse-y, 0px), ${spotlightColor}, transparent 45%)`,
          }}
          aria-hidden="true"
        />
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
};
```

### 3.2 Animated Number Ticker (`CountUp`)
- **Pattern**: Smooth numerical ticker for KPIs and telemetry metrics.
- **Fit for ChronosAI**: **Exceptional**. Applied to `TelemetryHUD.tsx` (Weekly Sessions, Active Constraints, Optimality Gap, Solved Quota).
- **Implementation Rules**:
  - Uses `font-mono tabular-nums` to guarantee steady baseline and zero jitter.
  - Honours `prefers-reduced-motion: reduce` by jumping instantly to the final target number.
  - Implemented via lightweight Framer Motion `useMotionValue` (zero extra dependencies).

### 3.3 CSS Grid Accordion for FAQ
- **Pattern**: Smooth expand/collapse using modern CSS Grid (`grid-template-rows: 0fr -> 1fr`) instead of deprecated `max-height` hacks.
- **Fit for ChronosAI**: **High**. Replaces buggy `max-height` accordion in `LandingPage.tsx:430`, delivering 60fps animations with full keyboard focus and ARIA accordion semantics.

---

## 4. Mobile Ergonomics & Platform Defenses Research

### 4.1 iOS Safari Sub-16px Auto-Zoom Defense
- **The Issue**: On iOS Mobile Safari, focusing any input element with `font-size < 16px` triggers an involuntary browser viewport zoom (typically to 110–120%). This breaks fixed navigation headers, misaligns sticky table headers, and requires cumbersome manual pinch-out to reset.
- **The Solution**:
  - Declare `text-base sm:text-xs` on all form controls in `Input.tsx` and `Select.tsx`.
  - On mobile (<640px), the font resolves to `1rem` (16px), satisfying iOS Safari's zero-zoom threshold.
  - On desktop (>=640px), Tailwind's `sm:` media query steps the font down to `0.75rem` (12px) for high density.

### 4.2 WCAG 2.5.5 / 2.5.8 Touch Target Hit-Slop Engineering
- **The Issue**: Small icon buttons (e.g. 28×28px theme toggles, table row delete buttons) violate accessibility guidelines and cause frequent miss-taps.
- **The Solution**:
  - Minimum visual size may remain compact on desktop, but on mobile/coarse pointers:
    - Set `min-h-[44px] min-w-[44px]`.
    - Alternatively, use invisible pseudo-element expansion:
      ```css
      .touch-target-expansion {
        position: relative;
      }
      @media (pointer: coarse) {
        .touch-target-expansion::before {
          content: '';
          position: absolute;
          inset: -8px; /* Extends 28px button to 44px interactive hitbox */
        }
      }
      ```

### 4.3 Elimination of `transition: all`
- **The Issue**: `transition: all` animates non-hardware-accelerated properties (like `height`, `width`, `padding`, `margin`, `box-shadow`), triggering layout recalibration and paint cycles on every frame.
- **The Solution**: Strictly replace with targeted CSS property transitions:
  - `transition: transform 120ms var(--ease-spring)`
  - `transition: opacity 150ms ease-out`
  - `transition: color 150ms ease-out, background-color 150ms ease-out, border-color 150ms ease-out`

---

## 5. Summary of Primitives to Scaffold in Batch 1 & 2

| Primitive Component | Location | Inspired By | Replaces |
| :--- | :--- | :--- | :--- |
| `Button.tsx` | `components/ui/Button.tsx` | Emil Kowalski + `DESIGN.md` §5 | 134 scattered button variants |
| `Input.tsx` & `Select.tsx`| `components/ui/Input.tsx` | iOS Auto-Zoom Defense | 69 scattered input variants |
| `Badge.tsx` | `components/ui/Badge.tsx` | `DESIGN.md` §5 (rounded 4px) | 44 scattered badges/chips |
| `SegmentedControl.tsx` | `components/ui/SegmentedControl.tsx` | OriginKit `charcoal-shuttle` | Disparate tab lists in 4 files |
| `SpotlightCard.tsx` | `components/ui/SpotlightCard.tsx` | React Bits (Pointer-Gated) | Flat cards in Workspace & Landing |
| `ResponsiveDialog.tsx` | `components/ui/ResponsiveDialog.tsx`| `MultiClassExportBar` Pattern | Centered modals on mobile viewports |
| `CountUp.tsx` | `components/ui/CountUp.tsx` | React Bits Framer Motion | Static numerical telemetry labels |

---

---

## 7. Deep Dive: OriginKit & React Bits Component Seams (`/codebase-design`)

Following the deep dive into OriginKit registry (`charcoal-shuttle`, `accordion-os`, `rolling-counter`) and React Bits patterns, we define exact seam architectures for the remaining UI upgrades:

### 7.1 Accessible Technical FAQ Accordion (`Accordion.tsx`)
- **Origin**: Inspired by OriginKit `accordion-os` and React Bits CSS Grid Accordion pattern.
- **Seam Design**:
  - Encapsulates `<button aria-expanded="...">` with rotating Lucide `ChevronDown` indicator.
  - Replaces fragile `max-height` transitions with CSS Grid `grid-template-rows: 0fr` to `1fr`.
  - Zero layout recalculation or text reflow during transitions.
  - Honours `prefers-reduced-motion` and keyboard accessibility (Enter/Space toggling).

### 7.2 Responsive Dialog & Mobile Bottom-Sheet (`ResponsiveDialog.tsx`)
- **Origin**: Adapted from the drawer and sheet patterns evaluated in OriginKit and React Bits.
- **Seam Design**:
  - On desktop (`sm:`): Renders as an accessible centered modal window with subtle hairline borders, backdrop blur, and escape key listener.
  - On mobile (`< 640px`): Automatically shifts into a smooth sliding bottom-sheet drawer (`.bottom-sheet-enter`) with a grab handle indicator, `overscroll-behavior: contain`, and `pb-safe` padding for iOS home indicator bars.
  - Traps focus and restores focus to the triggering element upon close.

### 7.3 High-Precision Telemetry Proof Strip (`ProofTelemetryStrip.tsx`)
- **Origin**: OriginKit `rolling-counter` combined with Precision Industrial Brutalist metrics plinths.
- **Seam Design**:
  - Replaces generic emoji proof cards with technical Lucide icons (`Cpu`, `ShieldCheck`, `Layers`, `Zap`).
  - Displays provable solver telemetry: 0.0% Optimality Gap, <50ms Solver Response, 100% Conflict-Free Quota, 10,000+ Multi-Tenant Capacities.
  - Includes pointer-gated spotlight reflection and monospace numerical tabulation (`tabular-nums`).

### 7.4 Wizard Mobile Card Fallbacks
- **Origin**: Micro-responsive tabular architecture.
- **Seam Design**:
  - In `Step3Cohorts.tsx`, `Step4Venues.tsx`, `Step5Educators.tsx`, `Step6Offerings.tsx`:
  - On desktop (`sm:`): Dense 6-column tabular layout for high-throughput batch editing.
  - On mobile (`< 640px`): Responsive card stack where each entity is an isolated card with 16px touch inputs, labeled field rows, and full-width 44px delete/edit buttons.

---

## 8. Implementation Sequencing

With research and component seam designs finalized, execution proceeds across Batches 2, 3, and 4 in accordance with `docs/audit/frontend/08-fix-plan.md`.

