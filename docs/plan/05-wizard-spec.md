# 05. Onboarding Wizard Specification & Feasibility Engine

**Status**: SPECIFICATION  
**Routes**: `/onboarding/step-1` through `/onboarding/step-8`  
**Guards**: Authenticated (`req.user.role === 'ADMIN'`) + `onboarding.status !== 'complete'`  
**Directives**: `/taste-skill` · `/modern-web-guidance` · `/emil-design-eng` · `/originkit`  

---

## 1. Step-by-Step Field Specifications

```
Progress Tracker:
[1. Profile] -> [2. Time Grid] -> [3. Academic Units] -> [4. Venues] -> [5. Educators] -> [6. Curricula] -> [7. Rules] -> [8. Solve & Ratify]
```

---

### Step 1: Institution Profile (`/onboarding/step-1`)
Establishes institutional identity, official signatories for publication wall charts, and default timezone.

- **Fields**:
  - `name`: Text (e.g. *"Imperial Institute of Engineering"*), required.
  - `code`: Text (e.g. *"IIE"*), 2–8 alphanumeric characters, required.
  - `logoUrl`: File upload (PNG/SVG, max 2MB) with immediate preview.
  - `address`: Textarea, optional.
  - `academicYear`: Select (e.g. *"2026-2027"*), required.
  - `term`: Segmented pill (`ODD` | `EVEN` | `ANNUAL` | `SUMMER`), required.
  - `timezone`: Searchable dropdown (e.g. *"Asia/Kolkata (UTC+5:30)"*), defaults to browser timezone.
  - `signatories`: Array of 3 official titles for vector PDF wall charts:
    - Slot 1: Timetable Incharge (Name + Title)
    - Slot 2: Head of Department (Name + Title)
    - Slot 3: Dean of Academic Affairs (Name + Title)
- **Validation**: Zod schema requiring `name`, `code`, `academicYear`, and at least 2 signatories.
- **Autosave Payload**: `PATCH /api/onboarding/step/1` with `{ institution: { ... } }`.

---

### Step 2: Time Structure & Grid Definition (`/onboarding/step-2`)
Dynamically constructs the institutional weekly matrix dimensions. Replaces all hardcoded 5-day $\times$ 8-slot assumptions.

- **Fields**:
  - `days`: Day-of-week checkboxes (`Mon`, `Tue`, `Wed`, `Thu`, `Fri`, `Sat`). Default: Mon–Fri.
  - `dayStart`: Time picker (e.g. `09:00`), step: 15m.
  - `slotMinutes`: Segmented picker (`30m` | `45m` | `50m` | `60m`). Default: `60m`.
  - `slotsPerDay`: Number stepper (5 to 10 periods). Default: `7`.
  - `breaks`: Dynamic array of break intervals:
    - `afterSlot`: Integer (e.g. `4` indicates after Period 4).
    - `minutes`: Duration (e.g. `60m` or `30m`).
    - `label`: Text (e.g. *"Lunch Recess & Transit"*).
- **Interactive Component**: Live reactive weekly matrix preview (`MiniTimeGridPreview`) that visually recalculates period times (`09:00-10:00`, `10:00-11:00`, etc.) and renders break dividers as parameters change.
- **Autosave Payload**: `PATCH /api/onboarding/step/2` with `{ timeConfig: { ... } }`.

---

### Step 3: Departments, Programs & Student Cohorts (`/onboarding/step-3`)
Constructs the academic student population hierarchy.

- **Fields**:
  - `departments`: Table of departments (`name`, `code`, `hodName`).
  - `programs`: Programs per department (`name`, `code`, `durationYears`).
  - `cohorts`: Specific student sections:
    - `programId`: Dropdown.
    - `academicYear`: Integer (1 to 5).
    - `semester`: Integer (1 to 10).
    - `section`: Text (e.g. `A`, `B`, `C`).
    - `headcount`: Number of enrolled students (e.g. `64`).
    - `baseVenueId`: Optional pinned room.
    - `advisorName`: Optional faculty mentor.
  - `studentGroups`: Optional lab practical sub-batches per cohort (e.g. `Batch A1 (32)`, `Batch A2 (32)`).
- **Bulk Cohort Generator**: Rapid creation modal:
  *"Generate for Department [CSE], Program [B.Tech], Year [3], Sections [A to D], Headcount [60] each"* $\to$ Instantly generates 4 cohorts.
- **CSV Support**: Upload `cohorts.csv` (Headers: `DepartmentCode,ProgramCode,Year,Semester,Section,Headcount,BaseVenueCode`).

---

### Step 4: Venues & Specialized Facilities (`/onboarding/step-4`)
Inventories classrooms, auditoriums, and specialized laboratories.

- **Fields**:
  - `code`: Unique room code (e.g. `LH-101`, `LAB-AI-01`).
  - `name`: Full descriptive label (e.g. *"Turing Computing Facility"*).
  - `building`: Campus building name/code (e.g. *"Aryabhata Block"*).
  - `floor`: Integer floor level.
  - `capacity`: Seating ceiling (e.g. `80`).
  - `venueType`: Segmented pill / dropdown (`LECTURE_HALL` | `COMPUTER_LAB` | `WET_LAB` | `WORKSHOP` | `SEMINAR`).
  - `equipmentTags`: Multi-select tags (`PROJECTOR`, `SMART_BOARD`, `GPU_CLUSTER`, `PNEUMATICS`).
  - `unavailableSlots`: Click-to-block mini calendar for maintenance windows.
- **CSV Support**: Upload `venues.csv` (Headers: `Code,Name,Building,Floor,Capacity,VenueType,Equipment`).

---

### Step 5: Educators & Faculty Teaching Load (`/onboarding/step-5`)
Configures instructional roster and ergonomic workload bounds.

- **Fields**:
  - `employeeCode`: Unique faculty identifier (e.g. `EMP-1042`).
  - `name`: Faculty title and full name (e.g. *"Dr. Meenakshi Sundaram"*).
  - `email`: Institutional email.
  - `departmentCode`: Home department code.
  - `qualifiedCourses`: Multi-select courses the educator is competent to deliver.
  - `maxHoursPerDay`: Numeric cap (Default: `4` hours).
  - `maxHoursPerWeek`: Numeric ceiling (Default: `18` hours).
  - `unavailableSlots`: Interactive weekly grid where clicking any cell marks an off-hour (e.g., Friday research afternoon).
  - `preferredSlots`: Optional preferred morning/afternoon slots.
- **Terminology Setting**: Institution selects preferred display word: `"Faculty"` | `"Teacher"` | `"Educator"` | `"Instructor"`.
- **CSV Support**: Upload `educators.csv` (Headers: `EmployeeCode,Name,Email,DepartmentCode,MaxHoursPerDay,MaxHoursPerWeek`).

---

### Step 6: Courses, Offerings & Curricular Allocation (`/onboarding/step-6`)
The core academic curricular mapping step. Connects Course $\times$ Cohort $\times$ Educator $\times$ Venue.

- **Fields per Course**:
  - `code`: Course code (e.g. `CS301`).
  - `name`: Title (e.g. *"Design & Analysis of Algorithms"*).
  - `type`: Course type (`THEORY` | `LAB` | `TUTORIAL` | `ELECTIVE`).
  - `lectureHours`: Weekly Lecture periods ($L$).
  - `tutorialHours`: Weekly Tutorial periods ($T$).
  - `practicalHours`: Weekly Practical periods ($P$).
- **Fields per Offering (Course Delivery Allocation)**:
  - `courseCode`: Select course.
  - `cohortCode`: Target student cohort.
  - `educatorCode`: Primary assigned faculty (or *"Auto-assign from qualified roster"*).
  - `sessionsPerWeek`: Integer count of periods per week.
  - `sessionDurationSlots`: `1` for standard period; `2` for contiguous 2-hour lab/lecture; `3` for 3-hour studio.
  - `requiredVenueType`: Required facility type (e.g. `COMPUTER_LAB`).
  - `electiveBasket`: Optional elective pool assignment.
  - `studentGroup`: Optional subgroup designation (e.g. Batch A1).
- **The Live Feasibility Meter** (detailed below in Section 3).

---

### Step 7: Dynamic HOD Rules & Soft Optimization Weights (`/onboarding/step-7`)
Configures institutional policies and solver ergonomic preferences.

- **Pre-Built HOD Rule Cards**:
  1. *Contiguous Multi-Hour Blocks*: Enforces unbroken consecutive periods for labs.
  2. *Temporal Day Blackouts*: Prohibits specific courses or faculty on designated days (e.g. *"No CS301 on Wednesday"*).
  3. *Weekly Frequency Quotas*: Strict quotas (e.g. *"Exactly 5 lectures of CS302 per week"*).
  4. *Daily Dispersion*: Caps session frequency (e.g. *"Maximum 1 lecture of Mathematics per day per cohort"*).
- **Conversational Rule Bar**: Natural language input parsing instructions via Gemini NLP Agent into SAT clauses.
- **Soft Constraint Preference Sliders** (1 to 100):
  - *Educator Idle Gap Minimization*: Weight `80` (avoids 3-hour gaps between faculty lectures).
  - *Daily Cohort Workload Balance*: Weight `70` (evens out daily student study strain).
  - *Faculty Preferred Timeslots*: Weight `40` (honors morning/afternoon teacher preferences).

---

### Step 8: Review, Feasibility Audit & Solve (`/onboarding/step-8`)
Pre-solve verification, solver dispatch, and status streaming.

- **Entity Summary Cards**: Visual count verification:
  - $\checkmark$ $4\text{ Cohorts}$ ($244\text{ total students}$)
  - $\checkmark$ $12\text{ Educators}$ ($186\text{ teaching capacity hours}$)
  - $\checkmark$ $8\text{ Venues}$ ($460\text{ total seating capacity}$)
  - $\checkmark$ $16\text{ Courses}$ ($148\text{ required slot-hours}$)
  - $\checkmark$ $4\text{ Active HOD Policies}$
- **Pre-Solve Feasibility Status**:
  - Green Checkmark: Mathematical bounds verified. Zero structural deficits.
- **Action**: High-contrast monochrome button: **"Generate Clash-Free Timetable"**.
- **Execution Stream Modal**:
  - Status progression: `QUEUED` $\to$ `SOLVING` $\to$ `OPTIMAL PROVEN` (with live timer).
  - Live solver metrics: Search gap (`0.0%`), memory overhead, branch decisions explored.
- **On Success**: Restrained confirmation banner $\to$ Direct navigation button: **"Open Academic Workspace"** (sets `onboarding.status = 'complete'`).
- **On Infeasibility**: Displays the exact **Minimal Unsatisfiable Subset (MUS)** explaining the contradiction in plain English (e.g. *"Educator Prof. Rao has 16 required teaching hours, but maxHoursPerWeek is set to 14"*), with a 1-click link returning directly to the offending step.

---

## 2. CSV Templates & Ingestion Specifications

### 2.1 Venues CSV (`venues.csv`)
```csv
Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags
LH-101,Alan Turing Auditorium,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR;SMART_BOARD
LH-102,Ada Lovelace Hall,Aryabhata Block,1,75,LECTURE_HALL,PROJECTOR
LAB-AI,AI & High Performance Computing Lab,Ramanujan Block,2,40,COMPUTER_LAB,GPU_CLUSTER;WORKSTATIONS
LAB-SYS,Systems & Operating Systems Lab,Ramanujan Block,2,35,COMPUTER_LAB,WORKSTATIONS
```

### 2.2 Educators CSV (`educators.csv`)
```csv
EmployeeCode,Name,Email,DepartmentCode,MaxHoursPerDay,MaxHoursPerWeek,QualifiedCourses
EMP-101,Prof. A. Rao,a.rao@apextech.edu,CSE,4,16,CS301;CS306
EMP-102,Dr. Meenakshi Sundaram,m.sundaram@apextech.edu,CSE,4,18,CS302;CS392
EMP-103,Prof. Neha Sharma,n.sharma@apextech.edu,CSE,3,14,CS303;CS393
EMP-104,Dr. Vikram Kapoor,v.kapoor@apextech.edu,CSE,4,18,CS304;CS391
```

### 2.3 Course Offerings CSV (`offerings.csv`)
```csv
CourseCode,CohortCode,EducatorCode,SessionsPerWeek,DurationSlots,RequiredVenueType,PinnedVenueCode
CS301,CSE-3A,EMP-101,4,1,LECTURE_HALL,LH-101
CS302,CSE-3A,EMP-102,4,1,LECTURE_HALL,LH-101
CS391,CSE-3A,EMP-104,1,2,COMPUTER_LAB,LAB-AI
CS393,CSE-3A,EMP-103,1,2,COMPUTER_LAB,LAB-SYS
```

---

## 3. The Live Feasibility Meter: Mathematical Formulation

Before triggering the computationally intensive CP-SAT worker, the client and server execute an instant ($< 5\text{ms}$) deterministic feasibility evaluation. If any inequality fails, the user is blocked from advancing with a clear structural explanation.

### Formula 1: Cohort Timeslot Capacity Bound
For every Student Cohort $c \in C$:
$$\sum_{o \in O_c} (\text{sessionsPerWeek}_o \times \text{durationSlots}_o) \le |D| \times S_{\text{day}} - |B_c|$$
Where:
- $O_c$: Course offerings assigned to cohort $c$.
- $|D|$: Number of active teaching days per week (e.g. 5).
- $S_{\text{day}}$: Total discrete periods per day (e.g. 7).
- $|B_c|$: Dedicated non-class break periods (e.g. 0 if lunch is between periods, or 5 if a designated slot is lunch).
- **Rule**: If demand $> \text{usable slots}$, trigger error: *"Cohort {code} requires {X} slot-hours, but the week only has {Y} available timeslots."*

### Formula 2: Educator Workload Feasibility Bound
For every Educator $e \in E$:
$$\sum_{o \in O_e} (\text{sessionsPerWeek}_o \times \text{durationSlots}_o) \le \min\left(\text{maxHoursPerWeek}_e, \; |D| \times \text{maxHoursPerDay}_e\right)$$
- **Rule**: If assigned teaching load exceeds configured capacity, trigger error: *"Educator {name} is assigned {X} hours/week, which exceeds their weekly cap of {Y} hours."*

### Formula 3: Specialized Venue Type Sufficiency Bound
For every specialized Venue Type $v_{\text{type}}$ (e.g. `COMPUTER_LAB`):
$$\sum_{o \in O_{v_{\text{type}}}} (\text{sessionsPerWeek}_o \times \text{durationSlots}_o) \le \sum_{v \in V_{v_{\text{type}}}} \left(|D| \times S_{\text{day}} - |\text{unavailableSlots}_v|\right)$$
- **Rule**: If aggregate lab demand across all departments exceeds total lab slots, trigger error: *"Specialized facility {v_type} has a demand of {X} hours, but the institution only has {Y} available lab slot-hours."*

---

## 4. Autosave & Recovery Architecture

```
User Input (Field edit / Table modification)
        |
        v
React Hook Form (Dirty state marked true)
        |
        +---> Write to localStorage cache (immediate 0ms fallback)
        |
        v (800ms debounce timer)
HTTP PATCH /api/onboarding/step/:stepIndex
        |
        +---> Success: Mark state 'SAVED'; clear localStorage entry
        |
        +---> Failure: Mark state 'ERROR'; retry; keep localStorage cache
```

- **Unload Guard**: An active `window.onbeforeunload` listener detects in-flight network requests or dirty form states, displaying a browser alert: *"You have unsaved changes in your timetable configuration."*
- **Tab Resumption**: Opening `/onboarding` checks `institution.onboarding.status` and navigates automatically to the latest uncompleted step.
