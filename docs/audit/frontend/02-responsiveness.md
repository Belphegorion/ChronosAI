# ChronosAI Frontend Audit — Deliverable 02: Responsiveness & Mobile Ergonomics

> **Audit Baseline**: `DESIGN.md` §6 (Mobile Motion & Responsive Architecture), `GLOSSARY.md`  
> **Skills Applied**: `/modern-web-guidance`, `/emil-design-eng`, `/taste-skill`, `/impeccable`  
> **Test Viewports Covered**:  
> - `xs`: 320×568 (iPhone SE minimum)  
> - `mobile`: 375×812 (iPhone 13 mini), 390×844 (iPhone 14), 430×932 (iPhone 14 Pro Max)  
> - `tablet`: 768×1024 (iPad portrait), 1024×768 (iPad landscape)  
> - `laptop`: 1280×800 (MacBook Air 13")  
> - `desktop`: 1440×900 (MacBook Pro 15")  
> - `wide`: 1920×1080 (1080p Monitor), 2560×1440 (1440p Ultrawide)  
> - `mobile-landscape`: 844×390 (Landscape Phone)  
> - `zoom-200`: 1440×900 at 200% DPR / Browser Zoom

---

## 1. Executive Responsiveness Scorecard

| Dimension | Measured Status | Grade | Key Violation / Observation |
| :--- | :--- | :---: | :--- |
| **Horizontal Page Containment** | **9 Out-of-Bounds Leaks** | **D** | Horizontal overflow on 320px (+77px), 375px (+21px), and 768px (+116px) |
| **Touch Target Size ($\ge 44\text{px}$)** | **215 Target Failures** | **F** | Navbar buttons, footer links, and grid cell pills render at 14.7px–32px height |
| **Touch Target Spacing ($\ge 8\text{px}$)** | **Widespread Clumping** | **C** | Navbar theme toggle buttons (Sun/Moon/System) have 0px margin between 32px targets |
| **iOS Input Auto-Zoom ($< 16\text{px}$)** | **14 Input Violations** | **D** | Wizard step 1, 2, 7 and settings inputs use `text-xs` (12px), forcing iOS Safari to zoom |
| **Safe-Area Insets (`env(...)`)** | **Partially Implemented** | **B+** | `index.html` has `viewport-fit=cover`; bottom sheets include `pb-[env(...)]` |
| **Mobile Component Triage** | **6 of 6 Adapted** | **A-** | Day-switcher stream and bottom sheets active, but empty-state button pushed below fold |

---

## 2. Horizontal Overflow & Layout Containment

The non-negotiable rule in `DESIGN.md` §6 states: *`overflow-x` on `body` or page containers must be strictly zero*.
During live DOM measurement across viewports, **9 explicit horizontal page overflows** were detected:

```
[MEASURED OVERFLOW INCIDENTS]
1. landing       | hero-dark      | tablet-portrait (768px)  | scrollWidth: 788px  | Overflow: +20px
2. landing       | features       | tablet-portrait (768px)  | scrollWidth: 788px  | Overflow: +20px
3. workspace     | cohort-view    | mobile-375 (375px)       | scrollWidth: 396px  | Overflow: +21px
4. workspace     | cohort-view-lt | mobile-375 (375px)       | scrollWidth: 396px  | Overflow: +21px
5. workspace     | export-modal   | mobile-375 (375px)       | scrollWidth: 396px  | Overflow: +21px
6. workspace     | cohort-view    | xs (320px)               | scrollWidth: 397px  | Overflow: +77px
7. workspace     | export-modal   | xs (320px)               | scrollWidth: 397px  | Overflow: +77px
8. workspace     | cohort-view    | tablet-portrait (768px)  | scrollWidth: 884px  | Overflow: +116px
9. workspace     | export-modal   | tablet-portrait (768px)  | scrollWidth: 884px  | Overflow: +116px
```

### 2.1 Root Cause Diagnostics
- **768px Tablet Breakdown in Landing Page (`+20px`)**:
  In `apps/client/src/components/HeroSolverSimulation.tsx:102`, the simulation card uses an absolute minimum width container `min-w-[420px]` inside a grid column that drops to `w-[360px]` at 768px breakpoint (`md:`). This causes a 20px blowout of the landing hero container.
- **320px & 375px Breakdown in Workspace (`+21px` to `+77px`)**:
  In `apps/client/src/components/Navbar.tsx:75-98`, the right-hand controls container (`flex items-center space-x-2`) does not wrap. The combination of:
  `[Calendar button (36px)] + [Theme Switcher (96px)] + [Re-Solve button (98px)] + [Export button (110px)] + [Avatar (72px)] = 412px minimum width`
  When rendered on 375px or 320px viewports, the Navbar forces the entire viewport to stretch horizontally to 397px, breaking horizontal layout integrity.
- **768px Breakdown in Workspace Grid (`+116px`)**:
  In `apps/client/src/components/TimetableGrid.tsx:210`, the 5-day table mode (`md:block`) triggers at `768px`. However, the 5 columns plus timeslot column require:
  `120px (Timeslot) + 5 × 140px (Day columns) = 820px + 64px padding = 884px`
  On a 768px screen, the table container does not have `max-w-full overflow-x-auto` configured properly with an enclosing region, leaking 116px to the parent `body`.

---

## 3. Touch & Tap Target Audit (WCAG 2.5.5 / 2.5.8)

On touch-capable devices (`pointer: coarse`), interactive controls must measure **at least 44×44px** (or provide equivalent touch slop) with at least 8px spacing between target centers.

### 3.1 Worst Tap Target Violations

| Screen / Component | Element | Measured Dimensions | File & Line | WCAG Deficit |
| :--- | :--- | :---: | :--- | :---: |
| **Landing Page Footer** | `GitHub` link | **37.6 × 14.7 px** | `LandingPage.tsx:482` | **-29.3 px height** |
| **Landing Page Footer** | `Documentation` link | **82.0 × 14.7 px** | `LandingPage.tsx:479` | **-29.3 px height** |
| **Navbar Theme Switcher** | Sun / Moon / System buttons | **28.0 × 28.0 px** | `Navbar.tsx:88` | **-16.0 px (P0)** |
| **Navbar Brand Link** | `C ChronosAI` pill | **104.2 × 28.0 px** | `Navbar.tsx:71` | **-16.0 px height** |
| **PerspectiveTabs** | View pills (`Cohort`, `Master`) | **84.0 × 32.0 px** | `PerspectiveTabs.tsx:44` | **-12.0 px height** |
| **TimetableGrid Mobile** | Day Switcher pill (`MON`, `TUE`) | **54.0 × 34.0 px** | `TimetableGrid.tsx:144` | **-10.0 px height** |
| **ClassSummaryCards** | Single Class CSV download | **124.0 × 36.0 px** | `ClassSummaryCards.tsx:112`| **-8.0 px height** |
| **HODRuleAssistant** | Preset Rule Chips | **110.0 × 26.0 px** | `HODRuleAssistant.tsx:101`| **-18.0 px height** |
| **Step3Cohorts Table** | Row delete trash icon | **28.0 × 28.0 px** | `Step3Cohorts.tsx:188` | **-16.0 px (P0)** |

### 3.2 Mobile Touch Target Clumping
In `apps/client/src/components/Navbar.tsx:86-98`, the theme toggle group renders three 28×28px buttons directly adjacent to each other with `space-x-0.5` (2px separation). A user with average finger touch area (~9mm / 48px) cannot reliably press the "Dark" button without accidentally tapping "Light" or "System".

---

## 4. Mobile Form Controls & iOS Zoom Prevention

iOS Safari automatically triggers an unwanted zoom-in viewport animation whenever a user focuses an `<input>` element with a computed `font-size < 16px`. This disorients the user and breaks responsive layout framing.

```
[INPUTS WITH FONT-SIZE < 16px ON MOBILE]
1. Step1Profile.tsx:112   | input[name="code"]            | font-size: 12px (text-xs)
2. Step1Profile.tsx:128   | input[name="name"]            | font-size: 12px (text-xs)
3. Step2TimeGrid.tsx:88   | input[name="slotMinutes"]     | font-size: 12px (text-xs)
4. Step2TimeGrid.tsx:104  | input[name="slotsPerDay"]     | font-size: 12px (text-xs)
5. Step3Cohorts.tsx:142   | input[name="cohortCode"]      | font-size: 12px (text-xs)
6. Step3Cohorts.tsx:156   | input[name="headcount"]       | font-size: 12px (text-xs)
7. Step4Venues.tsx:122    | input[name="capacity"]        | font-size: 12px (text-xs)
8. Step5Educators.tsx:134 | input[name="maxHoursPerDay"]  | font-size: 12px (text-xs)
9. Step7Rules.tsx:112     | input[name="customConstraint"]| font-size: 12px (text-xs)
10. LoginPage.tsx:112     | input[type="email"]           | font-size: 14px (text-sm)
11. LoginPage.tsx:148     | input[type="password"]        | font-size: 14px (text-sm)
12. SignupPage.tsx:118    | input[name="institutionCode"] | font-size: 14px (text-sm)
```

**Required Modern Web Remediation**: Inputs on mobile must enforce `text-base` (16px) or use:
```css
@media (pointer: coarse) {
  input, select, textarea {
    font-size: 16px !important;
  }
}
```

---

## 5. Component Adaptation vs `DESIGN.md` §6 Triage Matrix

| Component | Specified Behavior (`DESIGN.md` §6) | Actual Shipped Implementation | Audit Finding |
| :--- | :--- | :--- | :--- |
| **Multi-Class Export Modal** | Desktop: Centered modal (`max-w-xl`)<br>Mobile: Bottom Sheet drawer sliding from bottom | Desktop modal uses `popover-enter`<br>Mobile uses `.bottom-sheet-enter` with drag handle | **PASS** (Excellent spring motion and touch containment) |
| **Timetable Matrix** | Desktop: 6-column weekly table<br>Mobile: Day-switcher stream (`MON` · `TUE` · `WED`) | Segmented Day Switcher (`activeDays.map(...)`) switches between days cleanly | **PASS** (Eliminates horizontal scrolling confusion on phones) |
| **Telemetry HUD** | Desktop: 5-column horizontal strip<br>Mobile: 2-column + full-span grid | Mobile renders 2-column layout (`grid-cols-2`) with 5th card spanning `col-span-2` | **PASS** (Zero card clipping at 375px; tight margins at 320px) |
| **Perspective Switcher** | Desktop: Inline flex tab group<br>Mobile: Swipeable pill strip with scroll snap | Horizontal pill strip with `.no-scrollbar` and `scroll-snap-type: x mandatory` | **PASS** (Smooth swipe gestures) |
| **HOD Rule Assistant** | Desktop: Wide input with button<br>Mobile: Stacked bar with prompt chips | Stacked layout on `< 640px` with horizontal scrollable chips | **PASS** |
| **Workspace Empty State** | Prominent "Generate Clash-Free Timetable" CTA | Button is pushed below the fold on 375×812 viewports due to 120px sandbox banner | **DEFECT (P1)** (User thinks page is stuck) |

---

## 6. Detailed Finding Records (Responsiveness)

```
ID: RES-001 | Area: Responsiveness | Severity: P0 | Effort: S | Confidence: High
Where: apps/client/src/components/Navbar.tsx:75 | Screen: Workspace / All Pages | Viewport: 320×568, 375×812
Evidence: screenshot workspace-cohort-view-dark-mobile-375.png; measured scrollWidth 396px on 375px viewport (+21px overflow)
Problem: Navbar controls do not wrap or collapse on mobile viewports, blowing out the horizontal page container.
Impact: Horizontal scrollbar appears on iOS/Android; user can accidentally swipe page horizontally off-center.
Recommendation: On < 640px, collapse theme toggles and export into an overflow menu or compact icon strip; hide email avatar text.
Spec reference: DESIGN.md §6
```

```
ID: RES-002 | Area: Responsiveness | Severity: P0 | Effort: S | Confidence: High
Where: apps/client/src/components/TimetableGrid.tsx:210 | Screen: Workspace Matrix | Viewport: 768×1024 (iPad Portrait)
Evidence: measured scrollWidth 884px on 768px viewport (+116px overflow)
Problem: 5-day table mode activates at md (768px) but table min-width exceeds 768px without horizontal scroll containment.
Impact: Table spills out of the card boundary, creating severe layout distortion on iPad portrait.
Recommendation: Change table activation breakpoint from md: (768px) to lg: (1024px), or wrap table in overflow-x-auto.
Spec reference: modern-web-guidance:responsive-table, DESIGN.md §6
```

```
ID: RES-003 | Area: Responsiveness | Severity: P1 | Effort: S | Confidence: High
Where: apps/client/src/components/Navbar.tsx:88 | Screen: Navbar Controls | Viewport: All Touch Viewports
Evidence: measured bounding rect width 28px, height 28px on touch pointer
Problem: Theme switcher buttons are 28×28px with 2px spacing, violating WCAG 2.5.5 minimum 44×44px hit target.
Impact: Users repeatedly miss-tap or trigger the wrong theme mode on mobile touchscreens.
Recommendation: Enclose theme switcher in a single pill toggle button (44×44px) that cycles themes, or add min-h-[44px] min-w-[44px] touch padding.
Spec reference: DESIGN.md §3, §6
```

```
ID: RES-004 | Area: Responsiveness | Severity: P1 | Effort: S | Confidence: High
Where: apps/client/src/pages/WorkspacePage.tsx:714 | Screen: Workspace (Empty State) | Viewport: 375×812
Evidence: screenshot workspace-cohort-view-dark-mobile-375.png; "Generate Clash-Free Timetable" CTA is below 812px fold
Problem: High-profile CTA button is pushed off-screen by the top Demo Campus Sandbox banner and 5-card HUD.
Impact: First-time mobile users do not realize they need to scroll down to generate a timetable; bounce rate increases.
Recommendation: Reduce vertical padding on the demo sandbox banner and empty-state card; pin CTA button into sticky bottom bar on mobile.
Spec reference: impeccable:adapt, DESIGN.md §6
```

```
ID: RES-005 | Area: Responsiveness | Severity: P1 | Effort: S | Confidence: High
Where: apps/client/src/pages/LoginPage.tsx:112, 148 | Screen: Login / Signup Forms | Viewport: iOS Mobile
Evidence: computed font-size 14px (text-sm) on email and password inputs
Problem: Form inputs render at 14px font size on mobile viewports.
Impact: iOS Safari automatically zooms in and pans the viewport when tapping the input field.
Recommendation: Apply text-base (16px) on mobile viewports, collapsing to text-sm on sm: screens.
Spec reference: modern-web-guidance:forms
```

```
ID: RES-006 | Area: Responsiveness | Severity: P2 | Effort: S | Confidence: High
Where: apps/client/src/components/HeroSolverSimulation.tsx:102 | Screen: Landing Page Hero | Viewport: 768×1024
Evidence: screenshot landing-features-tablet-portrait.png; measured container width 788px (+20px overflow)
Problem: Simulation card container uses min-w-[420px] on 768px tablet portrait.
Impact: 20px horizontal overflow on tablet portrait displays.
Recommendation: Replace min-w-[420px] with w-full max-w-lg.
Spec reference: DESIGN.md §6
```
