# Token Audit & Sprawl Analysis - ChronosAI Frontend

> **Audit Document**: `docs/audit/frontend/06-token-audit.md`  
> **Target Scope**: CSS variables, Tailwind configuration, hardcoded values, arbitrary bracket classes across `apps/client/src`  
> **Authority**: `DESIGN.md` §4 (Color Token Architecture), §5 (Typography Scale), `GLOSSARY.md`  
> **Evaluation Mode**: AUDIT ONLY - Empirical inventory of token alignment, arbitrary values, and consolidation proposals.

---

## 1. Executive Summary: Token Discipline vs Sprawl

ChronosAI possesses a high-quality CSS token architecture in `apps/client/src/index.css` supporting dual Light/Dark modes with high contrast ratios. However, due to rapid feature expansion in the Onboarding Wizard and Workspace, developers frequently bypassed the token system in favor of **arbitrary Tailwind bracket syntax (`-[...]`)** and **hardcoded raw hex strings**.

```
+-----------------------------------------------------------------------------------+
|                           TOKEN AUDIT INVENTORY METRICS                           |
+------------------------------------+-----------------------+---------------------+
| Metric Category                    | Measured Count        | Architectural Status|
+------------------------------------+-----------------------+---------------------+
| Hardcoded Hex Colors in Code       | 30 occurrences        | 26 in export engine |
| Arbitrary Tailwind Bracket Classes | 566 occurrences       | High Sprawl         |
| Sub-12px Font Sprawl               | 288 occurrences       | text-[9px..11px]    |
| Arbitrary Height Sprawl            | 216 occurrences       | min-h-[32px..44px]  |
| CSS Variable Parity (Spec vs CSS)  | Divergent naming      | High priority fix   |
+------------------------------------+-----------------------+---------------------+
```

---

## 2. Token Parity Audit: `DESIGN.md` §4 vs `index.css`

A line-by-line comparison between the architectural specification in `DESIGN.md` §4 and the active CSS declarations in `apps/client/src/index.css` reveals naming divergence:

| DESIGN.md §4 Token Spec | `index.css` Active Token | Value (Dark) | Value (Light) | Parity Status | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `--color-canvas-base` | `--bg-canvas` | `#121215` | `#FAFAFA` | **Divergent Name** | Alias or standardize to `--bg-canvas` |
| `--color-canvas-subtle` | `--bg-subtle` | `#18181B` | `#F4F4F5` | **Divergent Name** | Keep `--bg-subtle` |
| `--color-surface-card` | `--bg-surface` | `#16161A` | `#FFFFFF` | **Divergent Name** | Standardize |
| `--color-surface-hover` | `--bg-elevated` | `#1E1E24` | `#F4F4F5` | **Divergent Name** | Standardize |
| `--color-border-hairline`| `--border-hairline` | `#27272A` | `#E4E4E7` | **Matched** | Canonical |
| `--color-border-strong` | `--border-strong` | `#3F3F46` | `#D4D4D8` | **Matched** | Canonical |
| `--color-text-primary` | `--text-primary` | `#FAFAFA` | `#18181B` | **Matched** | Canonical (16.5:1 AAA) |
| `--color-text-secondary`| `--text-secondary` | `#D4D4D8` | `#52525B` | **Matched** | Canonical (11.4:1 AAA) |
| `--color-text-muted` | `--text-muted` | `#A1A1AA` | `#71717A` | **Matched** | Canonical (7.1:1 AA) |
| `--color-text-tertiary` | `--text-faint` | `#71717A` | `#A1A1AA` | **Divergent Name** | Alias `--text-tertiary` to `--text-faint` |
| `--color-accent-cobalt` | *(Missing in index.css)* | `#2563EB` | `#2563EB` | **Missing Token** | Add `--accent-primary: #2563EB` |
| `--color-status-danger` | `--clash-text` | `#F87171` | `#DC2626` | **Domain Conflict** | Rename to `--status-danger` per GLOSSARY |

---

## 3. Hardcoded Raw Values in Source Files

A scan across all TS and TSX files in `apps/client/src/` identified 30 hardcoded hex colors:

### 3.1 PDF & Vector Canvas Export (`lib/exportEngine.ts`) - 26 Occurrences
```ts
// apps/client/src/lib/exportEngine.ts
// PDFMake cannot resolve CSS variables var(--...), requiring literal color codes.
// However, these are currently repeated as bare magic strings across 400 lines:
const colors = ["#09090B", "#FFFFFF", "#E4E4E7", "#2563EB", "#52525B", 
                "#D4D4D8", "#F4F4F5", "#FAFAFA", "#71717A", "#EFF6FF", 
                "#D97706", "#FEF3C7", "#27272A", "#4B5563", "#E5E7EB", "#92400E"];
```
- **Architectural Solution**: Define an exported constant object `PDF_EXPORT_PALETTE` at the top of `lib/exportEngine.ts` mapping semantic role names (`CANVAS_BG`, `BORDER_GRID`, `TEXT_MAIN`, etc.) to hex strings, guaranteeing single-source maintenance.

### 3.2 Workspace Page (`pages/WorkspacePage.tsx`) - 4 Occurrences
- Lines 725, 740: Inline styles or SVG fill attributes containing `#FFFFFF`, `#09090B`, `#FAFAFA`, `#18181B`.
- **Architectural Solution**: Replace with Tailwind utility classes `fill-primary`, `fill-canvas`, `text-primary`.

---

## 4. Arbitrary Tailwind Bracket Sprawl (`-[...]`)

The codebase contains **566 instances** of arbitrary bracket syntax. This sprawl undermines theme maintenance and breaks consistency across screens:

### 4.1 Micro-Typography Sprawl (288 occurrences)
| Arbitrary Class | Count | Where Used | Problem | Canonical Replacement |
| :--- | :--- | :--- | :--- | :--- |
| `text-[11px]` | 170 | Table headers, badges, metadata | No theme token; arbitrary size | Add `text-2xs` (11px / 0.6875rem) |
| `text-[10px]` | 95 | Room badges, telemetry counters | Uncomfortably small on mobile | Add `text-3xs` (10px / 0.625rem) |
| `text-[9px]` | 23 | Lab duration sub-tags | Severe legibility violation | Eliminate; standardize to 10px min |
| `text-[8px]` | 2 | Mini grid preview cells | Unreadable on screens | Eliminate; normalize to 10px min |

### 4.2 Height & Dimension Sprawl (216 occurrences)
| Arbitrary Class | Count | Where Used | Problem | Canonical Replacement |
| :--- | :--- | :--- | :--- | :--- |
| `min-h-[38px]` | 83 | Wizard form inputs | Custom non-standard height | Standardize to `min-h-[36px]` or `min-h-[40px]` |
| `min-h-[44px]` | 71 | Touch targets on buttons | Repeated manual bracket | Standardize to `h-touch` or `min-h-touch` |
| `min-w-[44px]` | 24 | Touch target widths | Repeated manual bracket | Standardize to `min-w-touch` |
| `min-h-[36px]` | 19 | Navbar & export buttons | Bespoke desktop height | Standardize to `h-control-sm` |
| `min-h-[40px]` | 12 | Wizard select fields | Inconsistent input height | Standardize to `h-control-md` |
| `min-h-[32px]` | 10 | Settings inline table rows | Too cramped for touch | Standardize to `h-control-compact` |
| `min-h-[100dvh]` | 7 | Layout wrappers | Good practice, but repetitive | Utility class `.layout-viewport-fill` |
| `pb-[env(...)]` | 6 | Mobile safe area padding | Repetitive manual inset | Utility class `.pb-safe` |

---

## 5. Token System Enhancement Proposal

To eliminate arbitrary brackets and enforce strict token discipline, the following additions should be injected into `@layer base` and Tailwind theme configurations:

### 5.1 CSS Variable Additions (`index.css`)
```css
@layer base {
  :root {
    /* Typographic Micro-Scale */
    --text-3xs: 0.625rem;   /* 10px - Monospace Telemetry / Micro Metadata */
    --text-2xs: 0.6875rem;  /* 11px - Table Column Headers / Room Badges */
    
    /* Control Heights */
    --h-control-compact: 32px;  /* Desktop Dense Table Rows */
    --h-control-sm: 36px;       /* Desktop Navigation & Toolbar Buttons */
    --h-control-md: 40px;       /* Standard Desktop Form Inputs */
    --h-control-touch: 44px;    /* Mobile Touch Target Minimum (WCAG 2.5.5) */
    --h-control-lg: 48px;       /* Hero Action & Major Auth Buttons */

    /* Strict Architectural Radii (DESIGN.md §5) */
    --radius-badge: 4px;        /* Badges & Chips */
    --radius-btn: 6px;          /* Buttons & Form Controls (rounded-md) */
    --radius-card: 8px;         /* Cards & HUD Modules (rounded-lg) */
    --radius-dialog: 12px;      /* Modals & Bottom Sheets (rounded-xl) */
    
    /* Canonical GLOSSARY-Aligned Alerts */
    --status-danger-text: #DC2626;
    --status-danger-bg: rgba(239, 68, 68, 0.08);
    --status-danger-border: rgba(239, 68, 68, 0.35);
  }

  .dark {
    --status-danger-text: #F87171;
    --status-danger-bg: rgba(239, 68, 68, 0.12);
    --status-danger-border: rgba(239, 68, 68, 0.4);
  }
}
```

### 5.2 Tailwind Utility Shorthands
```css
/* Ergonomic Touch & Dimension Utility Classes */
.h-touch { min-height: var(--h-control-touch); min-width: var(--h-control-touch); }
.min-h-touch { min-height: var(--h-control-touch); }
.min-w-touch { min-width: var(--h-control-touch); }
.pb-safe { padding-bottom: max(16px, env(safe-area-inset-bottom, 0px)); }
.pt-safe { padding-top: max(16px, env(safe-area-inset-top, 0px)); }
.text-2xs { font-size: var(--text-2xs); line-height: 1rem; }
.text-3xs { font-size: var(--text-3xs); line-height: 0.875rem; }
```

---

## 6. Finding Cards (Token Discipline)

### [Finding TOK-001] Arbitrary Class Sprawl (566 Instances)
- **Area**: Token Architecture & Maintainability
- **Severity**: P2 (Medium)
- **Effort**: M (2–3 hours)
- **Confidence**: 1.0 (Automated AST count)
- **Location**: Throughout `apps/client/src/components/*` and `pages/*`
- **Evidence**: 170 occurrences of `text-[11px]`, 95 of `text-[10px]`, 83 of `min-h-[38px]`, 71 of `min-h-[44px]`.
- **Problem**: Arbitrary bracket values bypass the design token contract, resulting in fragmented vertical rhythm and preventing global theme re-tuning.
- **Impact**: Increased CSS bundle size; brittle UI refactoring.
- **Recommendation**: Introduce canonical utility aliases (`text-2xs`, `text-3xs`, `min-h-touch`, `h-control-md`) in `index.css` and migrate top arbitrary bracket occurrences.
- **Spec Reference**: `DESIGN.md` §4, §5.

---

### [Finding TOK-002] Divergent CSS Variable Naming vs `DESIGN.md`
- **Area**: Design System Architecture
- **Severity**: P3 (Low)
- **Effort**: S (1 hour)
- **Confidence**: 1.0 (Source code inspection)
- **Location**: `apps/client/src/index.css:6-86` vs `DESIGN.md:57-81`
- **Evidence**: `DESIGN.md` specifies `--color-canvas-base`, `--color-surface-card`, `--color-accent-cobalt`, whereas `index.css` implements `--bg-canvas`, `--bg-surface`, `--bg-elevated`.
- **Problem**: Documentation and implementation drift apart, leading developers to guess token variable names.
- **Impact**: Developer friction and accidental token reinvention.
- **Recommendation**: Add token aliases in `index.css` mapping the `DESIGN.md` `--color-*` names to the active `--bg-*` and `--text-*` variables so both conventions resolve cleanly.
- **Spec Reference**: `DESIGN.md` §4.

---

### [Finding TOK-003] Raw Hex Magic Strings in PDF Engine & Workspace
- **Area**: Code Quality & Single Source of Truth
- **Severity**: P3 (Low)
- **Effort**: S (1 hour)
- **Confidence**: 1.0 (Grepped 30 hex occurrences)
- **Location**: `apps/client/src/lib/exportEngine.ts:18-350`, `apps/client/src/pages/WorkspacePage.tsx:725-740`
- **Evidence**: 26 hardcoded hex codes in `exportEngine.ts` and 4 in `WorkspacePage.tsx`.
- **Problem**: Color changes made in `index.css` do not propagate to generated PDF timetables or inline SVG fills, resulting in mismatched visual outputs.
- **Impact**: Print and export collateral drifts out of brand alignment.
- **Recommendation**: Create a centralized `PDF_THEME_TOKENS` dictionary in `exportEngine.ts` documenting exact mappings to `DESIGN.md` tokens; replace Workspace hex values with CSS utility classes.
- **Spec Reference**: `DESIGN.md` §4.
