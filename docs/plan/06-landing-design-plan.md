# 06. Landing Page Design Plan & Motion Choreography

**Status**: SPECIFICATION  
**Route**: `/` (Public Root)  
**Aesthetic**: Soft Architectural Zinc/Slate Precision (`DESIGN.md`)  
**Directives**: `/brandkit` · `/modern-web-guidance` · `/taste-skill` · `/emil-design-eng` · `/impeccable` · `/lenis` · `/gsap-core` · `/scroll-craft` · `/originkit`  

---

## 1. Design Grammar & Core Dials

```yaml
DESIGN_VARIANCE: 8        # Out-of-distribution: Architectural precision grid, technical telemetry, asymmetric pacing.
MOTION_INTENSITY: 5       # Purposeful micro-physics: Emil Kowalski spring responses, GSAP timeline scrubbing.
VISUAL_DENSITY: 6         # High information density with crisp tabular rhythm and generous whitespace.
PAGE_GRAMMAR: Working-Surface   # Real DOM operational simulation instead of static template marketing.
SIGNATURE_MOVE: Live-DOM-Solver-Resolution # Hero mini-grid resolves a red double-booking clash into green feasibility in real time.
```

### The Feeling Curve & Editorial Peak
- **Beat 1: The Crisis (Hero)** - Immediate recognition of university administrative exhaustion.
- **Beat 2: The Proof (Proof Strip)** - Cold mathematical certitude ($0\text{ clashes}$, $<8\text{s solve}$).
- **Beat 3: The Order (How It Works)** - Asymmetric, unhurried 4-step setup progression.
- **Beat 4: The Peak (The Neuro-Symbolic Showcase)** - Plain-English HOD intent compiling live into SAT clauses.
- **Beat 5: The Relief (Disruption Recovery)** - Zero-perturbation emergency substitution visual.
- **Beat 6: The Standard (Export Section)** - Vector A4 landscape wall charts ready for official Dean signatures.
- **Beat 7: The Resolution (FAQ & Close)** - Crisp answers and confident single action (`Start free`).

---

## 2. Section-by-Section Wireframe & Copy Specification

### 2.0 Sticky Navigation Bar (`<nav>`)
- **Structure**: `h-14`, sticky `top-0`, `z-40`, backdrop blur (`backdrop-blur-md bg-canvas/85 border-b border-hairline`).
- **Left**: ChronosAI geometric titanium monogram + wordmark + `CP-SAT` status pill (`font-mono text-[10px] text-muted`).
- **Center**: Smooth scroll anchor links (Lenis-enabled): `#how-it-works`, `#constraints`, `#disruptions`, `#exports`, `#faq`.
- **Right**:
  - `Log in` secondary button $\to$ `/login`.
  - `Start free` primary high-contrast monochrome CTA $\to$ `/signup`.
  - 3-State Theme Switcher (`Light` / `Dark` / `System`).

---

### 2.1 Hero Section: The Living Solver Matrix
- **Layout**: Asymmetric 2-column grid (`12-col: 7 cols copy, 5 cols live simulation` on desktop; stacked on mobile).
- **Left Column (Typography & Call to Action)**:
  - **Status Beacon**: Micro-dot with text: `OR-TOOLS CP-SAT • ZERO-CLASH GUARANTEED`.
  - **Headline** (`h1` with `text-wrap: balance`):  
    *"Zero-clash timetables for any university."*
  - **Subcopy** (`p` with `text-wrap: pretty`):  
    *"Configure your term, input faculty and courses, and solve complex multi-department schedules in seconds. Mathematically guaranteed conflict-free."*
  - **Action Group**:
    - Primary CTA: `Start free setup` $\to$ `/signup` (tactile button with arrow icon, min $44\text{px}$ touch target).
    - Secondary CTA: `Explore live demo` $\to$ Ephemeral demo sandbox trigger.
- **Right Column (Signature Move - Real DOM Mini-Grid Simulation)**:
  - A compact $3 \times 3$ interactive timetable grid rendered in real DOM (`<div>` table cells, no video or canvas bloat).
  - **Choreography (GSAP Loop)**:
    - Step 1: Cell shows a red double-booking clash (`Prof. Rao: CS301 in LH-101 vs CS304 in LH-102`).
    - Step 2: Telemetry flashes `CLASH DETECTED • RESOLVING`.
    - Step 3: GSAP moves the conflicting session to an empty slot with spring physics (`--ease-spring`).
    - Step 4: Red border transforms to crisp zinc hairline, and status beacon switches to green: `100% CLASH-FREE PROVEN (0.0% GAP)`.

---

### 2.2 Proof Strip: Institutional Monospace Telemetry
- **Layout**: Single-row horizontal metric ticker (`border-y border-hairline bg-surface/50 py-3`).
- **Telemetry Cells**:
  1. `[ 0 DOUBLE-BOOKINGS ]` - Mathematical invariant guaranteed across all faculty.
  2. `[ < 8s SOLVE TIME ]` - Sub-second satisfiability pruning via Google CP-SAT.
  3. `[ A4 WALL CHARTS ]` - Publication-ready vector PDFs with official letterhead.
  4. `[ EXCEL & CSV BOM ]` - Instant UTF-8 spreadsheet syndication.

---

### 2.3 How It Works: The 4 Asymmetric Steps
- **Layout**: 4-part horizontal progression cards with non-repeating layouts (avoiding 4-equal card slop):
  - **Step 01 - Define Academic Time Grid**: Days, slot durations (30/45/50/60m), and break boundaries.
  - **Step 02 - Batch Curricular Ingestion**: Upload faculty, rooms, courses, and cohort sections via CSV or visual table.
  - **Step 03 - Parameterized CP-SAT Optimization**: Solve millions of Boolean variables in seconds.
  - **Step 04 - Publish & Print Vector Wall Charts**: Distribute verified schedules across campus noticeboards and SIS portals.

---

### 2.4 Constraint Showcase: Plain-English HOD Policies
- **Layout**: Split comparison cards showing plain-English administrative intent side-by-side with compiled SAT solver logic:
  - *Card 1: Contiguous 2-Hour Practical Lab*  
    *"Merge Thursday AI Lab into an unbroken 2-hour double period."*  
    $\to$ Compiled SAT Invariant: $X_{s,v,t} = 1 \implies X_{s',v,t+1} = 1 \quad (t+1 \notin T_{\text{break}})$
  - *Card 2: Mid-Week Faculty Research Blackout*  
    *"Prof. Sharma has zero classes on Wednesday for departmental research."*  
    $\to$ Compiled SAT Clause: $\sum_{v,t} X_{\text{Sharma}, v, t \in \text{Wed}} = 0$
  - *Card 3: Strict Weekly Lecture Quota*  
    *"Exactly 5 lectures of Mathematics per week distributed across days."*  
    $\to$ Compiled Bound: $\sum_{d,t} X_{\text{Math}, d, t} = 5 \land \forall d: \sum_t X_{\text{Math}, d, t} \le 2$

---

### 2.5 Disruption Recovery: Emergency Faculty Substitution
- **Layout**: Interactive visual before/after slider showing instant response when a faculty member takes emergency medical leave:
  - **Before (Disruption Notice)**: Emergency leave marked for Dr. Vikram Kapoor. Two lab sections flagged in red.
  - **After (Autonomous Resolution)**: Minimal-perturbation graph search reassigns certified substitute Prof. Neha Sharma without displacing any other existing classes or violating workload limits.

---

### 2.6 Multi-Class Wall Chart Export Preview
- **Layout**: High-resolution photorealistic preview of an official A4 landscape cohort wall chart (`CSE-3A`):
  - College crest and institutional letterhead (`Apex Institute of Technology`).
  - Clear timetable grid with room numbers and faculty initials.
  - Official Dean of Academic Affairs attestation block.
  - Download sample PDF button.

---

### 2.7 Interactive FAQ & High-Contrast Footer
- **FAQ Accordion**: Built using semantic `<details>` and `<summary>` elements with native keyboard accessibility:
  - *"How does ChronosAI guarantee zero teacher clashes?"*
  - *"Can our university configure custom slot lengths and break times?"*
  - *"How does the CSV import handle formatting errors?"*
  - *"Can department heads adjust rules without writing code?"*
- **Footer**:
  - Institutional logo, copyright, terms, privacy, and GitHub repository links.
  - Final high-contrast CTA bar: *"Ready to eliminate timetable clashes forever?"* $\to$ `Start free setup`.

---

## 3. Motion Plan & Skill Allocation

| Motion Effect | Driving Skill | Technical Implementation |
|---|---|---|
| **Smooth Scrolling** | `/lenis` | `ReactLenis` provider with `lerp: 0.1`, gated to `(hover: hover) and (pointer: fine)`. |
| **Hero Grid Simulation** | `/gsap-core` | `gsap.timeline()` sequencing clash state, slide animation, and status beacon swap. |
| **Section Scroll Reveals** | `/scroll-craft` | Asymmetric scroll triggers; elements unblur and enter via `transform: translateY(12px)`. |
| **Tactile Buttons & Chips** | `/emil-design-eng` | Active spring press physics (`transform: scale(0.97)` on `:active` with `--ease-spring`). |
| **Segmented Controls** | `/originkit` | Charcoal-shuttle sliding indicator with spring momentum. |
| **Reduced Motion Fallback**| `/modern-web-guidance` | `@media (prefers-reduced-motion: reduce)` overrides all transitions to instant opacity toggles. |

---

## 4. Performance Budget & Metrics

- **First Contentful Paint (FCP)**: $< 0.9\text{s}$
- **Largest Contentful Paint (LCP)**: $< 2.0\text{s}$ (real DOM hero, zero heavy images or video tags).
- **Cumulative Layout Shift (CLS)**: $0.00$ (explicit width/height attributes; font fallback metrics).
- **Interaction to Next Paint (INP)**: $< 50\text{ms}$ (zero heavy blocking scripts).
- **Total Bundle Target**: $< 160\text{kB}$ gzipped (route-split landing chunk).
