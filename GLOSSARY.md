# Academic Timetable Engine

The domain context for institutional scheduling, academic resource allocation, and conflict-free automated course timetabling in higher education.

## Language

### Core Scheduling Entities

**Timeslot**:
A discrete, standardized unit of time within the institutional weekly calendar during which academic activities occur.
_Avoid_: Period, bell, hour, slot

**Session**:
A scheduled instance of academic instruction connecting an Educator, Student Cohort, Course Offering, and Venue for one or more contiguous Timeslots.
_Avoid_: Class, lecture, meeting, slot

**Course**:
An approved unit of academic curriculum defined by a syllabus, subject code, and credit structure (Lecture-Tutorial-Practical hours).
_Avoid_: Subject, module, paper, class

**Course Offering**:
An active delivery of a Course assigned to a specific academic term, department, and designated Educator.
_Avoid_: Class, course instance, batch course

**Student Cohort**:
An indivisible group of students belonging to the same academic program, year, and section who take core courses together.
_Avoid_: Class, batch, division, group

**Student Group**:
A partitioned subset of a Student Cohort formed specifically for laboratory, practical, or tutorial sessions requiring lower student-to-teacher ratios.
_Avoid_: Sub-batch, lab division, cluster

**Educator**:
An academic staff member authorized and responsible for delivering Course instruction.
_Avoid_: Teacher, professor, lecturer, instructor, faculty, staff

**Venue**:
A physical or virtual space with a bounded student capacity and specific pedagogical equipment (such as a lecture hall, chemistry wet lab, or computing cluster).
_Avoid_: Class, classroom, hall, room

**Timetable**:
A complete, mathematically verified, conflict-free matrix mapping all Course Offerings to Timeslots, Venues, and Educators across an academic term.
_Avoid_: Routine, time chart, master schedule

### Constraints & Invariants

**Hard Constraint**:
A non-negotiable physical or regulatory requirement that must never be violated under any circumstances for a Timetable to be valid.
_Avoid_: Absolute rule, must-have, blocker

**Soft Constraint**:
An institutional preference or ergonomic target whose violation incurs a calculated mathematical penalty in the objective function rather than invalidating the Timetable.
_Avoid_: Preference, nice-to-have, soft rule

**Conflict**:
An illegal condition where an Educator, Venue, or Student Cohort is simultaneously assigned to more than one Session in the same Timeslot.
_Avoid_: Clash, double-booking, collision, overlap

**Elective Basket**:
A curated group of elective Courses running concurrently across distinct Venues during identical Timeslots, from which each student chooses exactly one.
_Avoid_: Choice pool, bucket, elective cluster

**Consecutive Block**:
A sequence of contiguous Timeslots on the same day reserved for multi-hour sessions such as practical laboratory experiments or workshop studios.
_Avoid_: Double period, continuous class, extended slot

### Operations & Lifecycle

**Head of Department**:
The academic administrative authority empowered to define, adjust, and override scheduling rules and course allocations for an academic department.
_Avoid_: Chair, chief, department head, manager, HOD

**Dynamic Constraint**:
A configurable, user-defined scheduling rule injected into the solver at runtime by an authorized administrator without modifying core solver code.
_Avoid_: Custom rule, manual condition, ad-hoc constraint

**Contiguous Block Rule**:
A constraint binding two or more individual Sessions of the same Course into an unbroken, back-to-back block on the same day in the same Venue.
_Avoid_: Double lecture, double period, 2-hour class

**Temporal Blackout**:
A negative constraint explicitly prohibiting Sessions of a designated Course, Educator, or Cohort from being scheduled on a specific day or Timeslot range.
_Avoid_: Off-day, blocked day, blackout window

**Session Quota**:
A numerical constraint enforcing that a designated Course Offering receives an exact or bounded count of scheduled Sessions within an academic week.
_Avoid_: Lecture count, weekly frequency, class quota

**Disruption**:
An unplanned deviation from the published Timetable, such as faculty emergency leave, venue maintenance, or severe weather closure.
_Avoid_: Cancellation, change, emergency

**Substitution**:
A conflict-free, constraint-validated reassignment of an alternate Educator or rescheduling of a Session in response to a Disruption.
_Avoid_: Replacement, proxy, makeup class

**Workload Limit**:
The regulatory ceiling on the maximum number of teaching Timeslots an Educator can be assigned per day or per week.
_Avoid_: Faculty quota, hour ceiling, max load

**Batch Export**:
The simultaneous multi-format serialization and packaging of newly generated Timetables across multiple Student Cohorts.
_Avoid_: Mass download, bulk dump, multi-save

**Cohort Wall Chart**:
A publication-grade, landscape-formatted vector PDF or printed matrix displaying the term schedule of a single Student Cohort with institutional letterhead and official signature attestations.
_Avoid_: Notice board print, routine sheet, class chart

**Consolidated Master Schedule**:
A unified cross-departmental timetable matrix aligning all active Student Cohorts, Educators, and Venues along a synchronized institutional timeline.
_Avoid_: Full routine, all-in-one chart, giant schedule
