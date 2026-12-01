# Phase 0 Research: Year-Round Academic Calendars, Holiday Data Sources & Existing-Timetable Import

**Project**: ChronosAI — Multi-Tenant Autonomous Collegiate Timetable & Disruption Operating System  
**Document**: `docs/RESEARCH_CALENDAR.md`  
**Date**: 2026-12-01  
**Status**: Phase 0 Deliverable (Awaiting Phase 0 + Phase 1 Review Prior to Implementation)

---

## Executive Summary

Codebase inspection (`apps/server/src/seeds/sistecSeed.ts`, `packages/shared-types/src/institution.ts`) shows that ChronosAI models higher-education institutions with `Asia/Kolkata` as the default campus timezone and includes a full regional benchmark for **Sagar Institute of Science, Technology and Research (SISTec-R), Bhopal, Madhya Pradesh, India** (6-day Monday–Saturday week, 09:35 start, 6×60 min periods, 35 min lunch after Period 4, RGPV-affiliated semester structure). At the same time, the platform supports arbitrary timezones and international terminology.

Accordingly, this research grounds defaults in verified Indian higher-education regulations (**UGC Regulations 2018**, **AICTE**, **RGPV**, **DoPT**), while comparing **US Federal Credit Hour (34 CFR § 600.2)** and **European ECTS** rules so all thresholds are **configurable per academic year and term** rather than hardcoded.

---

## 0.1 How Academic Calendars Work

### 1. Structure of a College Academic Year

Across higher education, an academic year (typically **52 weeks** total) is partitioned into structural terms and operational phases:

1. **Term Cadence Models**:
   - **Two-Semester System (Most Common in Engineering & Universities)**: *Odd Semester* (e.g., Jul/Aug–Dec/Jan) and *Even Semester* (e.g., Jan–May/Jun), optionally followed by a *Summer / Remedial Term*. ChronosAI already enumerates `'ODD' | 'EVEN' | 'ANNUAL' | 'SUMMER'` in `AcademicTermSchema` (`packages/shared-types/src/institution.ts:34`).
   - **Trimester / Quarter System**: Three 10–12 week instructional terms (common in management/PGDM programs and some North American/Australian institutions).
   - **Annual System**: Single continuous instructional cycle (e.g., medical/paramedical/law cohorts).

2. **Operational Phases Within a Term / Year**:
   - **Orientation / Induction Week**: Non-regular or modified first-year schedule prior to standard class start.
   - **Active Teaching Weeks**: Standard weekly timetable execution (base timetable runs on these days).
   - **Internal Assessments / Mid-Semester Tests (MST / Sessional Exams)**: Periodic 3–6 day blocks where normal lectures are either suspended or compressed into morning/afternoon test windows. For example, **RGPV Bhopal 2025–2026 academic calendars** schedule a First Mid-Sem (~6–8 weeks after class commencement), Second Mid-Sem (~4–5 weeks later), and an optional Third Mid-Sem coordinated by HODs [Source 4].
   - **Revision / Preparatory / Study Leave**: 3–10 non-instructional days immediately before final theory exams (classes suspended; faculty available for doubt-clearing).
   - **Practical / Lab / Viva-Voce Examinations**: Typically 1–2 weeks near term end where labs and faculty are booked by exam batches rather than the weekly timetable [Source 4].
   - **End-Semester Theory Examinations**: Typically 3–5 weeks where classrooms and faculty switch to invigilation duties [Source 4].
   - **Evaluation & Result Processing / Admissions Window**: Post-exam grading and admissions periods.
   - **Vacations (Winter / Mid-Year & Summer Break)**: Multi-week continuous non-teaching spans.
   - **Reopening / Make-up & Compensatory Days**: Designated Saturdays or extra days converted into full teaching days (often mapped to a specific weekday's schedule, e.g., *"Saturday runs Monday's timetable"*) to recover lost instructional days.

### 2. Types of Non-Teaching & Modified Days

A year-round calendar engine must distinguish multiple day classifications because they affect **classes**, **attendance**, **educator availability**, and **minimum teaching-day compliance** differently:

| Category | Examples | Classes Run? | Counts Toward Teaching Days? | Notes for Scheduling |
|---|---|---|---|---|
| **Weekly Offs** | Sunday; 5-day Sat/Sun; alternating 2nd/4th Saturday | No | No | Defined in Settings (`WorkingWeek`), varies across 5-day, 5.5-day, and 6-day institutes |
| **Half-Day Working Day** | Saturday (periods 1–4 only) | Partial | Yes (or fractional/full per policy) | Requires per-weekday period cap override |
| **National / Gazetted Holidays** | Republic Day (Jan 26), Independence Day (Aug 15), Gandhi Jayanti (Oct 2) | No | No | Fixed Gregorian dates; under DoPT rules, no substitute holiday if falling on a weekly off [Source 5] |
| **Regional / State Gazetted Holidays** | State Foundation Day, Pongal, Bihu, Ganesh Chaturthi, Chhath | No | No | Governed by State Government notifications under the *Negotiable Instruments Act, 1881* [Source 6] |
| **Lunar / Lunisolar Festival Holidays** | Eid-ul-Fitr, Eid-ul-Adha, Muharram, Diwali, Holi, Dussehra, Easter, Lunar New Year | No | No | Gregorian dates shift every year; Hijri festivals can shift ±1 day on physical moon sighting [Source 7] |
| **Restricted / Optional Holidays** | Regional/faith observances (e.g., DoPT Restricted Holidays list) | **Yes** (institute remains open) | Yes | Classes run normally, but individual educators/students may request leave (critical for future teacher leave module!) |
| **Institute-Specific Events** | Foundation Day, Annual Cultural Fest, Sports Day, Convocation | No (or partial) | Configurable (`affectsTeaching` boolean) | Scoped to whole institute, specific department, year, or cohort |
| **Exam / Assessment Days** | Mid-Sem Tests, Practical Exams, End-Sem Theory Exams | No regular lectures | **Separate Exam-Day counter** | Rooms & faculty may be on exam duty; excluded from regular teaching days |
| **Vacations** | Summer Vacation, Winter Break | No | No | Multi-day date range; does not affect base weekly timetable |
| **Compensatory / Working-Day Override** | Working Saturday running Monday's timetable | **Yes** | Yes | Overrides a weekly off with a specified weekday or day-order schedule |

### 3. Regulatory Minimum Teaching Days & Hours (Verified Official Rules)

Because `sistecSeed.ts` and `InstitutionSchema` default to Indian engineering campuses (`Asia/Kolkata`, `ODD`/`EVEN`), Indian statutory bodies are the primary reference, supplemented by US and European norms for multi-region configurability:

1. **India — University Grants Commission (UGC) Regulations, 2018** *(Verified Primary Source)*:
   - **Regulation**: *University Grants Commission (Minimum Qualifications for Appointment of Teachers and other Academic Staff in Universities and Colleges and other Measures for the Maintenance of Standards in Higher Education) Regulations, 2018*, Gazette Notification No. `F.1-2/2017(EC/PS)`, dated **18 July 2018**, Clause **14.0 Teaching Days (14.1)** [Source 1].
   - **Minimum Teaching Days**: At least **180 teaching days** per academic year, defined as a **minimum of 30 weeks of actual teaching** in a 6-day week pattern (`30 × 6 = 180`). If an institution adopts a **5-day week pattern**, the number of teaching weeks must increase proportionally (36 weeks: `36 × 5 = 180`) to maintain the 180-day equivalent [Source 1].
   - **52-Week Annual Allocation (UGC Clause 14.1)**:
     - Teaching & Learning: **30 weeks** (180 days on 6-day; 36 weeks on 5-day).
     - Admissions, Examinations & Non-instructional co-curricular days (sports, college day): **12 weeks** (Universities) / **10 weeks** (Colleges) on 6-day; **8 weeks** on 5-day.
     - Vacations: **8 weeks** (Universities) / **10 weeks** (Colleges) on 6-day; **6 weeks** on 5-day.
     - Public Holidays: **2 weeks** (adjusted into teaching days if exceeded) [Source 1].
   - **Faculty Workload (UGC Regulations, 2018)**: Overall workload of full-time teachers >= **40 hours/week** during the 30 teaching weeks, including direct teaching-learning hours of **16 hours/week** (Assistant Professor) and **14 hours/week** (Associate Professor / Professor) [Source 2].

2. **India — AICTE Semester Norms (Technical / Engineering Education)** *(Verified)*:
   - **Structure**: **15 to 18 weeks** of academic work per semester, with a mandatory minimum of **90 teaching days per semester** (aligned with `180 days / 2 semesters = 90 days/semester`), excluding major university examination and admission windows [Source 3].

3. **India — RGPV (Bhopal, MP) Regional Semester Structure** *(Verified)*:
   - Odd semester typically spans Aug–Jan and Even semester Jan–Jun, including two mandatory Mid-Semester exams (plus an optional third), ~4–5 week End-Semester theory + practical window [Source 4].

4. **United States — Federal Credit Hour Standard (`34 CFR § 600.2`)** *(Verified)*:
   - Anchors a standard semester to **~15 weeks**; **1 semester credit hour** approximates at least **1 hour of classroom/direct faculty instruction** plus 2 hours of out-of-class work per week (~**15 instructional hours per credit per semester**, or equivalent over compressed terms) [Source 8].

5. **Europe — ECTS (European Higher Education Area, *ECTS Users' Guide*)** *(Verified)*:
   - Defines **60 ECTS credits** per full academic year (~30 ECTS/semester), where **1 ECTS = 25–30 hours** of total student workload (**1,500–1,800 hours/year**), typically across two ~15-week teaching semesters plus exam blocks [Source 9].

**Design Implication**: Do **not** hardcode `180` or `90` in core logic. Instead, store `minTeachingDays` on both `AcademicYear` (default `180`, configurable) and `Term` (default `90` for ODD/EVEN, configurable), plus optional `requiredTotalHours` / `creditHours` on `Course` / `CourseOffering` (derivable from `L+T+P × termWeeks` or explicitly configured), backed by selectable regulatory presets (`UGC/AICTE India — 180d/yr, 90d/sem`, `US 15-Week Credit Hour`, `ECTS 30-Week`, `Custom`).

### 4. How Real Timetabling Systems Model the Year View

Production scheduling engines separate **weekly structural recurrence** from **calendar-date instantiation** [Source 10, Source 11]:

1. **Base Weekly Template + Date-Specific Exceptions (RFC 5545 Pattern)**:
   - The CP-SAT solver generates a clash-free **base weekly timetable** (what ChronosAI already persists as `Timetable` + `TimetableSlot` indexed by `dayOfWeek: 1..7` and `startSlotIndex: 0..15`).
   - Dates in a term project from the active base timetable via a deterministic resolution rule, while **only exceptions** (cancellations due to holidays/exams, single-date substitutions/relocations, or compensatory sessions) are persisted as date-scoped deltas.
2. **Compensatory / Timetable-Swap Days**:
   - When a Monday holiday causes Monday labs or lectures to fall behind required semester hours, colleges declare a working Saturday (or non-exam day) to follow **Monday's weekday slot template** (`overrideDayOfWeek = 1`), preserving exact cohort/educator/venue non-overlap without touching the base timetable [Source 11].
3. **Day-Order Systems (Rotating Cyclical Index)**:
   - Common in autonomous Indian colleges (e.g., SRM, Loyola, PSG-style calendars): instead of binding sessions to Monday–Friday, sessions bind to **Day Order 1..N** (e.g., Day 1..Day 5 or Day 1..Day 6).
   - Each working date increments a monotonic `dayOrderIndex = (prevWorkingDayOrder % N) + 1`. Holidays **freeze/skip** the counter rather than dropping a Day Order—so if Wednesday (Day 3) is a holiday, Thursday runs **Day 3**, preventing Monday/Wednesday courses from losing disproportionate hours.
   - Must be **configurable (OFF by default)** because most affiliated engineering colleges (like SISTec-R / RGPV) use fixed Mon–Fri / Mon–Sat weekday mapping.
4. **Alternating-Week Rules (Week A / Week B)**:
   - Institutions operating `5.5-day` or `alternating Saturdays` (e.g., 1st & 3rd Saturdays working, 2nd & 4th Saturdays off—very common in Indian AICTE/state colleges and government polytechnics) apply an explicit week-of-month or ISO-week parity rule before computing active teaching days.
5. **UniTime Date Patterns**:
   - **UniTime** explicitly separates *Time Patterns* (days of week + time) from *Date Patterns* (the exact calendar bitmask of active dates excluding term breaks and holidays) [Source 10].

### 5. UX Benchmark of Existing Academic Timetable & ERP Products

| Product | What Works Well (Adopt) | What Fails / Causes Friction (Avoid) |
|---|---|---|
| **WebUntis** [Source 12] | Visually grays out / strikes through holiday periods directly on the dated week timetable; clearly badges `CANCELLED`, `SUBSTITUTED`, and `COMPENSATORY` states; blocks invalid edits on holidays. | Complex multi-module enterprise menus that overwhelm small/medium college coordinators. |
| **UniTime** [Source 10] | Interactive calendar grid where clicking dates marks holidays/breaks; automatic calculation of valid class meeting dates per term. | Steep academic-IT configuration jargon ("date pattern bitmasks") unsuitable for fast onboarding. |
| **aSc TimeTables** [Source 12] | Rapid, keyboard/mouse-friendly substitution/override workflow with conflict warnings and fair-load cues. | Desktop-first legacy split between timetable generation and web calendar exceptions. |
| **Fedena / Classic ERPs** [Source 11, Source 12] | Unified institutional event calendar feed. | Loose coupling: adding a holiday in the ERP calendar often fails to automatically cancel classes or update subject-hour shortfall counters without manual re-sync; duplicated tables across screens. |

**UX Takeaway for ChronosAI**: Maintain **one source of truth** (each piece of information in one component):
- `Settings` owns `WorkingWeek` rules + timings + college logo.
- A dedicated **Academic Calendar** view (`/app/calendar` or Workspace sub-view) owns the 12-month heatmap overview, Month detail, Event management, and Teaching-Days Shortfall Audit.
- Drilling into a **Week** opens the dated Timetable Grid (reusing `TimetableGrid` with date headers, holiday banners, and exception badges—never duplicating the grid in two separate components).
- **Color-blind-safe coding**: Pair every status color with a **pattern/icon/short-code badge** (`H` Holiday, `R` Restricted, `E` Exam, `V` Vacation, `C` Compensatory, `½` Half-Day) and WCAG AA contrast.

---

## 0.2 Holiday Data Sources Evaluation

### 1. Candidate Sources Comparison

| Source | Accuracy (National / Fixed) | Regional & Lunar Festival Coverage (e.g., India States) | Cost | Offline Behavior | Licensing & Legal Risk |
|---|---|---|---|---|---|
| **Official Gov Lists** (e.g., India DoPT Gazetted/Restricted OMs, State NI Act Gazettes) [Source 5, Source 6] | **Authoritative (100%)** | **100%** (covers 17 Delhi / 14+3 state Gazetted + Restricted Holidays list) | Free | Offline once imported/curated | Public government circulars; published annually as PDFs (no official JSON API) |
| **Python `holidays`** (`vacanza/python-holidays`) [Source 13] | High for national fixed holidays | Good for major states (`subdiv='MP'`, `'MH'`, `'KA'`, etc.); incomplete for institute-specific or minor restricted holidays | Free (OSS) | **100% offline** (pure Python dataset/rules) | **MIT License** (permissive, commercial-safe) |
| **npm `date-holidays`** (`commenthol/date-holidays`) [Source 14] | High for fixed national holidays | Supports ISO 3166-2 + Hijri/Chinese/Hebrew algorithms, but Hindu *Tithi* lunisolar dates and late state gazettes can drift | Free (OSS) | **100% offline** (bundled JSON/YAML) | Code: **ISC**; **Data files: CC BY-SA 3.0** (ShareAlike obligation on bundled data derived from Wikipedia!) |
| **Nager.Date API** (`date.nager.at`) [Source 15] | High for supported countries (~100 countries: US, EU, UK, etc.) | **India (`IN`) is NOT supported** (verified via Nager.Date docs) | Free (self-hostable) | Requires local Docker/cache or internet | **MIT License** |
| **Calendarific API** [Source 16] | High | Covers 230+ countries & 3,300+ subdivisions (`IN` states); Restricted Holidays vary by subdivision depth | Free tier: 500 req/mo (non-commercial, attribution); Starter **$100/yr**, Business **$500/yr** | Online API (must cache locally) | **Commercial License** (free tier forbids commercial SaaS) |
| **Google Calendar Public ICS Feeds** (e.g., `en.indian#holiday@group.v.calendar.google.com`) | Good for major national/religious days | Coarse (no state-level granularity for all 28 Indian states; no restricted/gazetted distinction) | Free | Cacheable once downloaded | No SLA / undocumented feed stability |
| **Manual + Bulk Import (CSV / Excel `.xlsx` / `.ics`)** | **100%** (matches institute's exact official circular) | **100%** (includes institute Foundation Day, Sports Day, local regional holidays, Eid adjustments) | Free | **100% offline** | Zero external license liability |

### 2. Core Risks of Auto-Filled Holiday Data

1. **Floating Lunar & Lunisolar Festival Dates**:
   - Islamic holidays (*Eid-ul-Fitr*, *Eid-ul-Adha*, *Muharram*, *Milad-un-Nabi*) depend on physical crescent-moon sightings in India and regularly shift by **±1 day** relative to tabular Hijri predictions [Source 7].
   - Hindu, Sikh, Jain, and Buddhist holidays (*Diwali*, *Holi*, *Dussehra*, *Mahavir Jayanti*, *Guru Nanak Jayanti*) depend on regional *Panchang* *Tithi* boundaries at sunrise/sunset, causing North vs. South India 1-day differences.
2. **Late Annual State Gazette Publications**: State governments under the *Negotiable Instruments Act, 1881* typically publish next-year holiday lists in Q4; static npm/PyPI packages shipped earlier in the year can omit or misdate state holidays [Source 6].
3. **Restricted vs. Compulsory Confusion**: Importing a blanket public list often mixes **Gazetted** (campus closed) with **Restricted/Observance** days (campus open, classes run!). Silently applying restricted holidays as non-teaching days would artificially erase valid teaching weeks.
4. **License Contamination**: Bundling `date-holidays` data directly exposes the repo to **CC BY-SA 3.0** share-alike terms on the holiday dataset [Source 14].

### 3. Holiday Data Recommendation

1. **Never hardcode holiday dates** in scheduling or solver logic. Persist all holidays/events per tenant and academic year in MongoDB (`CalendarEvent`) so every entry is editable, deletable, and auditable.
2. **Primary Ingestion**: Support **Bulk Import via CSV, Excel (`.xlsx`), and iCalendar (`.ics`)** with an explicit **Preview & Review Staging Screen** (matching dates, showing conflicts with existing classes, letting admins classify each row as `HOLIDAY` vs `RESTRICTED_HOLIDAY` vs `INSTITUTE_EVENT` and toggle `affectsTeaching`).
3. **Optional Pre-Fill ("Suggest Holidays")**:
   - Provide an **offline, MIT-clean curated template pack** (starting with **India Gazetted + Major Festivals Pack** for `2025–2028` and **US Federal / UK Bank Holiday Packs**, plus an optional pluggable `python-holidays` adapter on the Python microservice for international countries—avoiding `date-holidays` CC BY-SA 3.0 and avoiding unauthenticated external API dependencies).
   - Suggested holidays are **never applied silently**: clicking *"Suggest Holidays for Region"* loads candidates into a **Review Drawer** tagged `source: 'SUGGESTED'` with a clear banner: *"Verify lunar/festival dates (e.g., Eid, Diwali, Holi) and state circulars before confirming."*

---

## 0.3 Existing-Timetable Import Research

### 1. Real-World College Timetable Formats & Layouts

Colleges store legacy schedules in diverse artifacts before adopting an automated solver:

| Format | Prevalence | Real-World Structure & Complexity |
|---|---|---|
| **Excel Workbooks (`.xlsx`)** | Very High (~70%+ of colleges) | Multi-sheet or single-sheet workbooks; frequently use **merged cells** for 2-hour/3-hour labs, multi-line text inside a single cell (`"CS301\nDr. A. Kumar\nLH-101"`), letterhead banner rows above the grid, and color-coded legends. |
| **CSV / TSV Exports** | High | Flat relational rows from existing ERP/SIS (`Day, Period, Class, Subject, Teacher, Room, Type`) or exported grid sheets. Frequently encoded in UTF-8 with BOM, UTF-16LE (Windows Excel "Unicode Text"), or Windows-1252/Latin-1. |
| **Legacy Excel (`.xls` BIFF8)** | Moderate | Older administrative files from Excel 97–2003. |
| **PDF / Word (`.docx`) Wall Charts** | Moderate–High | Printed notice-board PDFs or scanned signatures. Often rasterized scans or multi-table Word layouts without semantic structure. |
| **Scanned Images / Photos (`.png` / `.jpg`)** | Low–Moderate | Phone photos of physical notice boards; prone to skew, shadows, and OCR hallucination. |

**Common Structural Layouts**:
1. **Class-by-Day Grid** *(Most Common)*: One sheet or section block per Cohort/Section; rows = Days (`Mon..Sat`) and columns = Periods (`P1..P7` or `09:00-10:00`), OR transposed (rows = Periods, columns = Days).
2. **Educator-wise / Teacher-wise Grid**: One block per faculty member showing which class/room they teach each period.
3. **Venue-wise / Room-wise Grid**: One block per room/lab showing occupancy across days/periods.
4. **Consolidated Flat List**: Normalized table where each row represents one scheduled session (`Cohort, Day, StartPeriod/Time, Duration, Course, Educator, Venue, SessionType`).

### 2. Technical & Security Evaluation of Parsers

- **`exceljs` (`^4.4.0`, already installed in `apps/server/package.json`)**:
  - Parses OpenXML `.xlsx` / `.xlsm` natively in Node.js with **MIT license**.
  - Exposes `worksheet.mergedCells` / `worksheet.model.merges` so we can unwrap merged lab blocks (`B4:C4` = 2-period contiguous lab starting at slot `B`, duration `2`!) instead of reading empty `undefined` slave cells [Source 17].
  - **Limitation**: `exceljs` does **not** support legacy binary `.xls` (BIFF8) [Source 17].
- **Why NOT npm `xlsx` (SheetJS `0.18.5`)**:
  - The public npm `xlsx@0.18.5` package has unpatched high-severity vulnerabilities (**CVE-2023-30533 Prototype Pollution** and **CVE-2024-22363 ReDoS**), and newer patched versions moved off the standard npm registry [Source 18]. Pulling `xlsx@0.18.5` into ChronosAI would violate our OWASP security posture.
- **CSV / Encoding / Injection Hardening**:
  - ChronosAI already has `apps/server/src/utils/csvParser.ts` (handles UTF-8/UTF-16 BOM, quoted commas/newlines, and blocks `__proto__`/`constructor`/`prototype` keys) and `csvEscape()` (CWE-1236 formula neutralization).
  - For arbitrary college CSVs, we must add magic-byte + BOM inspection (`UTF-8`, `UTF-16LE`, `UTF-16BE`, `Windows-1252` fallback via `TextDecoder`), strict **5MB file limit** (`multer.memoryStorage()`), magic-byte verification (`PK\x03\x04` ZIP header for `.xlsx`; detect OLE2 `D0 CF 11 E0` to distinguish password-protected `.xlsx` or legacy `.xls` and return crisp, specific error messages), and XML/zip-bomb entry limits.

### 3. Import Format Scope Decision

- **Supported Now (Phase 3)**:
  1. **Excel (`.xlsx`)** and **CSV / TSV (`.csv`, `.tsv`)**.
  2. **All 4 Grid/List Layouts**:
     - **Flat List** (`cohort, day, period/time, duration, course, educator, venue, type`)
     - **Class-by-Day Grid** (days × periods OR periods × days, single-sheet stacked tables or multi-sheet per cohort)
     - **Teacher-wise Grid** (sheets/blocks per educator)
     - **Room-wise Grid** (sheets/blocks per venue)
  3. **Canonical Downloadable Templates**: Both `.xlsx` (multi-sheet grid + flat list) and `.csv` templates pre-populated with realistic examples.
  4. **Explicit Rejection with Actionable Error**: Legacy `.xls` binary files (`Save as .xlsx or .csv`) and password-protected `.xlsx` (`Remove workbook encryption before upload`), verified by magic bytes rather than trusting filename extension.
- **Deferred (Post-Phase 3)**:
  - **PDF, `.docx`, and Image/Scan OCR Extraction**: Deferred because PDF table extraction and mobile-photo OCR have variable accuracy (merged borderless cells, rotated headers, multi-line abbreviations) and risk silent mis-schedules unless backed by visual bounding-box review.
  - **How PDF / Image Import Plugs In Later (Zero Rework)**:
    Our import pipeline uses an **Intermediate Canonical Matrix (`ParsedGridTable[]` / `ParsedFlatRow[]`)** behind an `ImportExtractor` seam:
    `Uploaded File -> Magic-Byte Router -> [CsvExtractor | XlsxExtractor | (Future: PdfTableExtractor / VisionOcrExtractor)] -> LayoutDetector -> Column/Cell Mapper -> Entity Normalizer -> Audit Engine -> Resolve -> Commit`.
    Adding PDF or image support later only adds one new extractor adapter producing the exact same `ParsedWorkbook` DTO and feeding straight into the existing Review, Reconciliation, and Audit stages.

---

## 0.4 Summary Recommendations, Risks & Open Questions

### Recommended Model & Scope Summary

1. **Calendar Model**:
   - Keep **Settings** (`Institution.timeConfig` + `WorkingWeekConfig` + `logoUrl`) as the single source of truth for periods, timings, breaks, working days, half-days, alternating Saturdays, and Day-Order toggle.
   - Store **`AcademicYear`**, **`Term`**, **`CalendarEvent`** (date ranges + optional recurrence rules + scope + `affectsTeaching`), and **`CalendarDayException`** (only per-date deviations: cancelled, rescheduled, substituted, or compensatory sessions) in MongoDB.
   - Compute the dated timetable **on demand** by projecting the active base `Timetable`/`TimetableSlot` onto a date range `[from, to]`, applying `WorkingWeekConfig`, Day-Order progression, `CalendarEvent` blocks, and `CalendarDayException` deltas—cached per `(institutionId, academicYear, term, range)` in Redis/memory and invalidated on write.
2. **Holiday Data Approach**:
   - Ship with **no hardcoded holiday dates** in scheduling logic.
   - Provide **CSV / `.xlsx` / `.ics` bulk import** with preview, plus optional offline **Region Holiday Suggestion Packs** (MIT-clean curated templates + optional `python-holidays` adapter) that **always require explicit admin confirmation** before saving.
3. **Import Format Scope**:
   - Support **`.xlsx`** (via `exceljs` with merged-cell propagation) and **`.csv`/`.tsv`** across **Flat List** and **Grid** layouts (Cohort, Educator, or Venue indexed; days-as-rows or days-as-cols), with downloadable `.xlsx` and `.csv` templates, deterministic non-AI auto-detection + optional strict-JSON Gemini assist (temperature `0`, untrusted-data framing, AI-off fallback). Defer PDF/image OCR behind the `ImportExtractor` seam.

### Key Risks Identified

| Risk | Impact | Mitigation |
|---|---|---|
| **Lunar/regional holiday drift** | Auto-suggested Eid/Diwali off by ±1 day could cancel wrong classes | Tag auto-suggested events `source: 'SUGGESTED'`, surface a confirmation gate highlighting lunar/floating holidays, and make all dates editable. |
| **Mandatory `Educator.email` breaks imports & skippable teacher accounts** | Current `EducatorSchema` requires unique `email`; importing a timetable without teacher emails or skipping email in setup would fail | Relax `Educator.email` to optional with a MongoDB partial unique index (`email: { $type: 'string', $gt: '' }`), and remove synthetic `@apextech.edu` placeholders. |
| **Password Policy vs. Existing Signup Tests** | `SignupRequestSchema` currently enforces `PasswordComplexityRegex` (tested in `auth.test.ts` & `schemas.test.ts`), whereas Feature 3 specifies NIST SP 800-63B (length + common-password blocklist, **no** composition rules) | Define `TeacherAccountPasswordSchema` strictly per NIST SP 800-63B without weakening existing `SignupRequestSchema` tests—and ask owner whether to migrate `SignupRequestSchema` later. |
| **Legacy `.xls` & Password-Protected Files** | `exceljs` cannot read BIFF8 `.xls` or encrypted OOXML | Detect OLE2 magic bytes (`D0 CF 11 E0`) upfront and return HTTP `422` RFC 7807 diagnostics instructing Save As `.xlsx` / `.csv` or decrypting first. |
| **Excel Merged Cells & Multi-line Strings** | Naïve row iteration misses duration of 2-hour labs and merges course/faculty/room | Unwrap `worksheet.mergedCells` spans into explicit `(startSlot, durationSlots)` and tokenize multi-line/delimited cell text in the mapping preview. |

### Open Questions for Review Before Phase 2

1. **Password Policy Scope**: Should the NIST SP 800-63B policy (min 10–12 chars + common-password blocklist, no uppercase/symbol composition mandate) apply **only to the new Teacher Account setup & reset flows** (keeping existing admin `/api/auth/signup` complexity regex tests untouched), or should we also migrate admin signup & update those existing tests?
2. **Minimum Teaching Days Calculation for Half-Days**: When an institution enables a `5.5-day` week (e.g., Saturday has 4 periods instead of 7), should a Saturday count as `1.0` teaching day toward the UGC 180-day / AICTE 90-day counter, `0.5` day, or be configurable (`halfDayWeight: 0.5 | 1.0`, default `1.0` per Indian college norms where Saturday is counted as an instructional working day while shortfalls also track total **teaching hours**)?
3. **Exam Days & Faculty Availability**: Should `EXAM` events automatically mark affected rooms/faculty as busy for any non-exam compensatory scheduling on the same day, or simply suspend regular timetable sessions across the targeted scope? (Proposed default: suspend regular classes for targeted scope; allow optional room/faculty blackout).
4. **Uploaded Import File Retention**: How many days should original imported timetable files be retained in private non-web-root storage before automatic purge via `scripts/retention-cleanup.mjs` (proposed default: **90 days** for timetable artifacts; **immediate deletion** for teacher credential import sheets)?

---

## Sources & Citations

1. **University Grants Commission (UGC), India** — *UGC Regulations on Minimum Qualifications for Appointment of Teachers and other Academic Staff in Universities and Colleges and other Measures for the Maintenance of Standards in Higher Education, 2018* (Gazette Notification No. `F.1-2/2017(EC/PS)`, 18 July 2018), Clause 14.0 Teaching Days (180 teaching days / 30 weeks): [https://www.ugc.ac.in/pdfnews/4033931_UGC-Regulation_min_.Qualification_Jul2018.pdf](https://www.ugc.ac.in/pdfnews/4033931_UGC-Regulation_min_.Qualification_Jul2018.pdf)
2. **University Grants Commission (UGC), India** — *Workload of Teachers (40 hrs/week total; 16 hrs/week Assistant Professor, 14 hrs/week Associate/Professor)*, UGC Regulations 2018 via [ugc.gov.in](https://www.ugc.gov.in/)
3. **All India Council for Technical Education (AICTE)** — *Approval Process & Model Academic Calendar Guidelines (15–18 weeks/semester, minimum 90 teaching days/semester)*: [https://www.aicte.gov.in/](https://www.aicte.gov.in/)
4. **Rajiv Gandhi Proudyogiki Vishwavidyalaya (RGPV), Bhopal** — *Official Academic Calendars 2025–2026 (Odd & Even Semester Mid-Sem and End-Sem Theory/Practical schedules)*: [https://www.rgpv.ac.in/](https://www.rgpv.ac.in/)
5. **Department of Personnel and Training (DoPT), Government of India** — *Annual Office Memorandum on Gazetted (17 Delhi / 14+3 outside Delhi) and Restricted Holidays (any 2 optional; no substitute off for weekend gazetted holidays)*: [https://dopt.gov.in/](https://dopt.gov.in/)
6. **Government of India / State Holiday Notifications** — *Negotiable Instruments Act, 1881 State Public & Restricted Holiday Lists*: [https://www.india.gov.in/](https://www.india.gov.in/)
7. **Lunar & Lunisolar Calendar Variance (India Regional & Moon-Sighting Holidays)** — documented across `commenthol/date-holidays` ([https://github.com/commenthol/date-holidays](https://github.com/commenthol/date-holidays)) and Indian festival gazette timing practices.
8. **U.S. Department of Education — Electronic Code of Federal Regulations (`34 CFR § 600.2`)** — *Definition of a Credit Hour (15-week semester, 1 hr direct instruction + 2 hrs out-of-class work per credit/week)*: [https://www.ecfr.gov/](https://www.ecfr.gov/)
9. **European Higher Education Area (EHEA) — ECTS Framework** — *60 ECTS/year, 25–30 hours total student workload per ECTS credit (1,500–1,800 hours/year)*.
10. **UniTime Open-Source University Timetabling** — *Date Patterns & Academic Session Holiday Configuration*: [https://www.unitime.org/](https://www.unitime.org/)
11. **College ERP Calendar Hooks & Day-Order / Working-Saturday Swaps** — *Academic Calendar & Timetable Coupling Patterns* (Edumerge / Day-Order systems).
12. **Timetable & ERP UX Benchmarks** — *aSc TimeTables / Substitutions* ([https://www.asctimetables.com/](https://www.asctimetables.com/)), *WebUntis*, and *Fedena*.
13. **`vacanza/python-holidays`** — *MIT License, offline country/subdivision support including India states (`IN`, `subdiv='MP'`)*: [https://github.com/vacanza/python-holidays](https://github.com/vacanza/python-holidays) & [https://pypi.org/project/holidays/](https://pypi.org/project/holidays/)
14. **`commenthol/date-holidays`** — *ISC code license + CC BY-SA 3.0 data license*: [https://github.com/commenthol/date-holidays](https://github.com/commenthol/date-holidays)
15. **Nager.Date Public Holiday API** — *MIT License; India (`IN`) unsupported*: [https://github.com/nager/Nager.Date](https://github.com/nager/Nager.Date)
16. **Calendarific API** — *Pricing, commercial licensing restrictions on free tier, India regional coverage*: [https://calendarific.com/](https://calendarific.com/)
17. **ExcelJS (`exceljs`)** — *OpenXML `.xlsx` parsing, `worksheet.mergedCells`, and non-support of BIFF8 `.xls`*: [https://www.npmjs.com/package/exceljs](https://www.npmjs.com/package/exceljs)
18. **SheetJS (`xlsx@0.18.5`) Security Advisories** — *CVE-2023-30533 (Prototype Pollution) & CVE-2024-22363 (ReDoS) on frozen npm `0.18.5` release*.
19. **iCalendar Libraries (`ical-generator` MIT, `ical.js` MPL-2.0, `node-ical` Apache-2.0)** — RFC 5545 parsing & generation options.
20. **NIST Special Publication 800-63B** — *Digital Identity Guidelines: Authentication and Lifecycle Management (minimum length, common/breached password blocklisting, elimination of arbitrary composition rules)*: [https://pages.nist.gov/800-63-3/sp800-63b.html](https://pages.nist.gov/800-63-3/sp800-63b.html)
