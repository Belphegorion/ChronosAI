# ChronosAI User Guide: Year-Round Calendar, Timetable Import & Skippable Teacher Accounts

**Last Updated**: 2026-12-02  
**Audience**: College Administrators, Deans, Coordinators, Heads of Department (HODs), and Faculty

---

## 1. Year-Round Academic Calendar, Working Week & Exam Timetables

### 1.1 Configuring Your College Working Week (Full Day, Half Day, Holiday & 2nd/4th Saturday Off)
1. Open **Settings → Time Structure** (or **Setup Wizard → Step 2**).
2. For each weekday (`Mon`–`Sun`), select whether the day is a **Full Day**, **Half Day** (and set the morning period cap, e.g., `4` periods on Saturday), or **Holiday / Weekly Off**.
3. If your college follows an alternating weekend policy (such as **2nd & 4th Saturdays Off**), toggle **Alternating Off Pattern** and select **`2nd & 4th Weeks Off`** (or Odd/Even/1st & 3rd Working).
4. Choose how half-days count toward minimum teaching-day compliance (`1.0` full day or `0.5` half day) and select a regulatory preset (**UGC/AICTE 180d/90d**, **US Credit Hour**, **ECTS**, or **Custom**).
5. Optional: Enable **Day-Order Mode** (`Day 1..K`) if your campus rotates day orders across holidays instead of fixed Monday–Saturday weekdays.

### 1.2 Academic Years, Terms & Holidays (`/app/calendar`)
1. Navigate to **Calendar** in the top navigation bar (`/app/calendar`).
2. Create your **Academic Year** (e.g., `2026-2027`, only one year can be `ACTIVE` at a time) and add non-overlapping **Terms / Semesters** (`Odd`, `Even`, `Summer`).
3. Add holidays and events using:
   - **+ Add Event**: Single-day or multi-day `HOLIDAY`, `RESTRICTED_HOLIDAY` (campus stays open), `VACATION`, `EXAM`, `INSTITUTE_EVENT`, or `COMPENSATORY_DAY`.
   - **Suggest Holidays**: Preview regional gazetted/festival holiday packs (`IN_GAZETTED`, `US_FEDERAL`, `UK_BANK`) and review lunar tentative flags before confirming—suggestions are never applied silently.
   - **Import CSV / ICS**: Upload `.csv`, `.xlsx`, or `.ics` holiday feeds with a row-by-row validation preview before saving.
4. Click any date in the **Year Overview** (12-month color-and-badge legend) to inspect running vs. suspended classes, or switch to **Week Timetable** to view the dated schedule grid.

### 1.3 Teaching Compliance & Compensatory Make-Up Days
- Open the **Teaching Compliance** tab to see live **Effective Teaching Days**, **Lost Days**, and per-course/per-educator **Required vs. Scheduled Hours**.
- Click **"Schedule Compensatory Day"** next to any suggested off-Saturday to assign a missed weekday's timetable (e.g., *"Saturday runs Monday's timetable"*) without regenerating your base schedule.

### 1.4 Exam Timetables
- Open the **Exam Timetables** tab on `/app/calendar` to **Auto-Arrange Clash-Free** or manually draft `MID_SEM`, `END_SEM`, `PRACTICAL`, `INTERNAL`, or `REMEDIAL` datesheets.
- Publishing an exam timetable verifies zero cohort/venue/invigilator clashes and automatically suspends regular lectures during the exam window (with optional room & educator blackouts).
- Export the year calendar or exam datesheet to **PDF** (includes your uploaded institutional logo with a clean text-only fallback when no logo is set), **Excel (.xlsx)**, or **iCalendar (.ics)**.

---

## 2. Importing an Existing Timetable (`/onboarding/import` or `/app/import`)

1. **Choose Your Path**: On Setup Step 1 (or Settings → Educators), click **"Import my current timetable"**. You can download ready-made **`.xlsx`** or **`.csv`** templates anytime.
2. **Upload**: Upload your `.xlsx`, `.csv`, or `.tsv` file (up to 5 MB). Legacy binary `.xls` and password-protected workbooks are detected and rejected with actionable instructions. Re-uploading an identical file detects duplicates and lets you resume or upload as a new version. Raw files are stored privately outside the web root for 90 days.
3. **Detect & Map**: ChronosAI auto-detects **Class Grids**, **Educator Grids**, **Room Grids**, or **Flat Lists**, including merged lab blocks and breaks. Review and adjust the layout, orientation, header row, or default batch before continuing. (Works 100% deterministically even with AI assist disabled; cell text is treated strictly as untrusted data.)
4. **Normalize & Reconcile**: Review proposed **Jaro-Winkler name merges** (e.g., `"Dr. A. Kumar"` and `"A Kumar"`) and verify the inferred **Time Structure** (`days`, `dayStart`, `slotMinutes`, `slotsPerDay`, `breaks`) before auditing.
5. **5-Category Audit**: Inspect the 0–100 Health Score and filter issues by:
   - **Hard Conflicts** (teacher/room/class double-booking, broken lab blocks)
   - **Structural** (missing fields, out-of-bounds slots)
   - **Workload Quality** (daily caps, consecutive runs, uneven weekly spread)
   - **Calendar Fit** (holiday collisions & teaching-day impact)
   - **Data Quality** (duplicates, ambiguous labels)
6. **Resolve or Auto-Repair**: Fix slots inline, accept suggested fixes, ignore non-blocking warnings with a recorded reason, or click **"Auto-Repair Conflicts via OR-Tools"** to compute a minimal-perturbation conflict-free repair with a **Before/After diff**.
7. **Commit & Undo**: Commit atomically as an official published baseline (or draft if acknowledged). Use **Undo Import (Rollback)** anytime from the session summary to cleanly revert imported entities and restore your prior institutional snapshot.

---

## 3. Skippable Teacher Accounts & Faculty Portal

1. **Optional at Every Level**:
   - In **Setup Step 5 (Educators)**, click **"Skip Accounts for Now"** to keep all educators as scheduling-only entities (`0` user accounts created—the entire timetabling & calendar system runs normally).
   - Even without skipping globally, leaving an individual teacher's email blank creates a schedule-only `Educator`.
2. **Three Provisioning Modes** (in Setup Step 5 or **Settings → Educators**):
   - **Auto-Generate Strong Temporary Password (Recommended)**: Generates a cryptographically random password shown **once** in a one-time modal + downloadable CSV sheet, then hashed with Argon2id and wiped from memory.
   - **Self-Setup Invite Link**: Generates a 7-day hashed invite token so the teacher sets their own passphrase without admin knowledge.
   - **Admin-Typed Passphrase**: Validated against **NIST SP 800-63B** (`10–128` characters, spaces/Unicode allowed, checked against common/breached passwords and teacher name/email—no brittle symbol composition rules).
3. **In-Memory Bulk Upload**: Uploading a `.csv`/`.xlsx` sheet containing passwords parses strictly in memory and never writes plaintext credentials to disk, import sessions, or logs.
4. **First-Login Rotation & Teacher Self-Service (`/app/teacher`)**:
   - Teachers provisioned with temporary or admin-set passwords are prompted on first login to choose a permanent NIST passphrase (`mustChangePassword`).
   - Once updated, teachers access a strictly self-scoped read-only portal (`/app/teacher`) showing their dated weekly timetable, academic calendar, and teaching hours summary.
