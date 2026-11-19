# Multi-Class Timetable Batch Export & Wall Chart Generation Engine

We evaluated client-side HTML canvas snapshotting versus a unified headless vector PDF and streaming CSV batch export engine for institutional academic timetables. We decided on a dual-tier export architecture: a client-assisted headless vector PDF compiler with explicit `@page { size: A4 landscape; }` page-break rules per Student Cohort, coupled with a UTF-8 BOM encoded consolidated CSV spreadsheet and structured JSON archive. This guarantees that academic deans and department heads can download newly made timetables across multiple classes simultaneously with zero visual degradation, crisp typography, and standard Excel spreadsheet compatibility.

## Considered Options

- **Client-Side Canvas/DOM Rasterization (`html2canvas`)**: Traditional choice in web prototypes. Rejected because rendering large timetable matrices to HTML5 canvas causes blurry bitmap rasterization, clipping on high-DPI screens, lacks native multi-page pagination per cohort, and produces unsearchable pixel PDFs unsuitable for collegiate notice board printing.
- **Client-Assisted Headless Vector Print & Multi-Format Serializer (Selected)**: The export engine compiles dedicated print-styled DOM sheets with CSS `@page` landscape geometry, explicit `page-break-after: always` cohort boundaries, and institutional letterheads. The engine outputs:
  1. Multi-page vector PDF wall charts (1 page per cohort) using Chromium/Edge headless compositor stages.
  2. Master Multi-Class CSV with UTF-8 BOM byte-order marks preventing Excel character corruption.
  3. Structured JSON archives for student information system (SIS) sync.

## Consequences

- Administrators can download schedules for all departmental classes in a single click or export individual cohort views.
- Exported PDFs are 100% crisp vector documents with selectable text, scalable for A4 and A3 bulletin board wall charts.
- The export interface is encapsulated behind the `TimetableExporterAdapter` deep module seam, keeping callers agnostic of rendering engines and serializations.
