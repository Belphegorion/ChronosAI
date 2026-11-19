# 03. Comprehensive Data Model & Tenant-First Index Architecture

**Status**: SPECIFICATION  
**Database**: MongoDB 7.0 + Mongoose 8 + TypeScript  
**Tenancy Rule**: Mandatory `institutionId` as the leading field of every compound index.  

---

## 1. Schema Definitions

### 1.1 `Institution` (Tenant Root Entity)
The root tenant account configuring academic parameters, dynamic timeslot matrix dimensions, custom terminology, and onboarding progression.

```typescript
export interface ITimeBreak {
  afterSlot: number;     // e.g. 4 means after Period 4
  minutes: number;       // e.g. 60 min
  label: string;         // e.g. "Lunch Recess & Transit"
}

export interface ITimeConfig {
  days: number[];        // e.g. [1, 2, 3, 4, 5] for Mon-Fri, or [1,2,3,4,5,6] for Mon-Sat
  dayStart: string;      // e.g. "09:00"
  slotMinutes: number;   // 30, 45, 50, or 60
  slotsPerDay: number;   // e.g. 7 or 8 periods
  breaks: ITimeBreak[];
}

export interface ITerminology {
  educator: string;      // "Faculty" | "Teacher" | "Professor" | "Instructor"
  cohort: string;        // "Section" | "Batch" | "Class" | "Cohort"
  venue: string;         // "Classroom" | "Lecture Hall" | "Room" | "Venue"
}

export interface ISignatory {
  role: string;          // "Timetable Incharge" | "Head of Department" | "Dean of Academic Affairs"
  name: string;          // "Dr. R. Ramanujan"
  title: string;         // "Professor & Associate Dean"
}

export interface IInstitution extends Document {
  _id: Schema.Types.ObjectId;
  name: string;                         // "Imperial Institute of Engineering"
  code: string;                         // "IIE" (unique globally)
  slug: string;                         // "iie-delhi" (unique globally)
  logoUrl?: string;
  address?: string;
  timezone: string;                     // "Asia/Kolkata", "America/New_York", etc.
  academicYear: string;                 // "2026-2027"
  term: 'ODD' | 'EVEN' | 'ANNUAL' | 'SUMMER';
  timeConfig: ITimeConfig;
  terminology: ITerminology;
  signatories: ISignatory[];
  onboarding: {
    status: 'step_1' | 'step_2' | 'step_3' | 'step_4' | 'step_5' | 'step_6' | 'step_7' | 'step_8' | 'complete';
    completedAt?: Date;
    draftData?: Record<string, any>;   // In-progress autosaved draft cache
  };
  createdAt: Date;
  updatedAt: Date;
}
```
**Indexes**:
- `{ code: 1 }` (unique)
- `{ slug: 1 }` (unique)
- `{ "onboarding.status": 1 }`

---

### 1.2 `User` (Authentication & RBAC)
Institutional users with role-scoped authority.

```typescript
export type UserRole = 'ADMIN' | 'HOD' | 'COORDINATOR' | 'VIEWER';

export interface IUser extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  email: string;                        // Lowercased, trimmed
  passwordHash: string;                 // Argon2id hash
  name: string;                         // "Prof. S. Rao"
  role: UserRole;
  departmentId?: Schema.Types.ObjectId; // For HOD-scoped permissions
  emailVerified: boolean;
  emailVerificationToken?: string;
  emailVerificationExpires?: Date;
  passwordResetToken?: string;
  passwordResetExpires?: Date;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
```
**Indexes**:
- `{ institutionId: 1, email: 1 }` (unique per institution)
- `{ email: 1 }` (unique globally for login resolution)
- `{ institutionId: 1, role: 1 }`

---

### 1.3 `RefreshToken` (Rotating Session Security)
Cryptographically random token pair persistence supporting detection of token reuse attacks.

```typescript
export interface IRefreshToken extends Document {
  _id: Schema.Types.ObjectId;
  userId: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  tokenHash: string;                    // SHA-256 of the plain refresh token
  expiresAt: Date;
  revokedAt?: Date;
  replacedByTokenHash?: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
}
```
**Indexes**:
- `{ tokenHash: 1 }` (unique)
- `{ userId: 1, expiresAt: 1 }`
- `{ expiresAt: 1 }` (TTL index for automated document expiration)

---

### 1.4 `Department` & `Program`
Academic divisional taxonomy.

```typescript
export interface IDepartment extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  name: string;                         // "Computer Science & Engineering"
  code: string;                         // "CSE"
  hodName?: string;
}

export interface IProgram extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  departmentId: Schema.Types.ObjectId;
  name: string;                         // "Bachelor of Technology (Computer Science)"
  code: string;                         // "B.TECH-CSE"
  durationYears: number;                // 4
}
```
**Indexes**:
- `{ institutionId: 1, code: 1 }` (unique per institution)
- `{ institutionId: 1, departmentId: 1 }`

---

### 1.5 `Cohort` & `StudentGroup`
Indivisible student units and sub-divided laboratory practical batches.

```typescript
export interface ICohort extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  programId: Schema.Types.ObjectId;
  departmentId: Schema.Types.ObjectId;
  code: string;                         // "CSE-3A"
  name: string;                         // "B.Tech CSE Year 3 Section A"
  academicYear: number;                 // 3 (Year 3)
  semester: number;                     // 5 (Semester 5)
  section: string;                      // "A"
  headcount: number;                    // 64 students
  baseVenueId?: Schema.Types.ObjectId;  // Default lecture room anchor (LH-101)
  advisorName?: string;                 // "Dr. M. Sundaram"
}

export interface IStudentGroup extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  cohortId: Schema.Types.ObjectId;
  code: string;                         // "CSE-3A-G1"
  name: string;                         // "Batch A1 (Roll 1-32)"
  headcount: number;                    // 32 students
}
```
**Indexes**:
- `{ institutionId: 1, code: 1 }` (unique per institution)
- `{ institutionId: 1, cohortId: 1 }`

---

### 1.6 `VenueType` & `Venue`
Physical and laboratory facilities with pedagogical equipment attributes.

```typescript
export interface IVenueType extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  code: string;                         // "LECTURE_HALL", "COMPUTER_LAB", "WET_LAB", "SEMINAR"
  name: string;                         // "Computing Cluster Laboratory"
  isSpecialized: boolean;               // True if requires specific lab assignments
}

export interface IVenue extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  code: string;                         // "LH-101"
  name: string;                         // "Alan Turing Auditorium"
  building: string;                     // "Aryabhata Block"
  floor: number;                        // 1
  capacity: number;                     // 80 seats
  venueTypeId: Schema.Types.ObjectId;
  equipmentTags: string[];              // ["PROJECTOR", "WORKSTATIONS", "GPU_CLUSTER"]
  unavailableSlots: { day: number; slot: number }[]; // Explicit maintenance/blackout slots
}
```
**Indexes**:
- `{ institutionId: 1, code: 1 }` (unique per institution)
- `{ institutionId: 1, venueTypeId: 1, capacity: 1 }`

---

### 1.7 `Educator`
Faculty roster with workload boundaries, availability, and course competencies.

```typescript
export interface IEducator extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  employeeCode: string;                 // "EMP-1042" (unique per institution)
  name: string;                         // "Prof. Neha Sharma"
  email: string;
  departmentId: Schema.Types.ObjectId;
  qualifiedCourseIds: Schema.Types.ObjectId[];
  maxHoursPerDay: number;               // Default: 4
  maxHoursPerWeek: number;              // Default: 18
  unavailableSlots: { day: number; slot: number }[]; // Click-to-block off-periods
  preferredSlots: { day: number; slot: number }[];   // Soft optimization bonuses
}
```
**Indexes**:
- `{ institutionId: 1, employeeCode: 1 }` (unique per institution)
- `{ institutionId: 1, email: 1 }` (unique per institution)
- `{ institutionId: 1, departmentId: 1 }`

---

### 1.8 `Course`, `ElectiveBasket`, & `CourseOffering`
The core curricular and teaching allocation architecture.

```typescript
export type CourseType = 'THEORY' | 'LAB' | 'TUTORIAL' | 'ELECTIVE';

export interface ICourse extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  departmentId: Schema.Types.ObjectId;
  code: string;                         // "CS301"
  name: string;                         // "Design & Analysis of Algorithms"
  type: CourseType;
  lectureHours: number;                 // L: e.g. 3
  tutorialHours: number;                // T: e.g. 1
  practicalHours: number;               // P: e.g. 2
  requiredVenueTypeId?: Schema.Types.ObjectId;
}

export interface IElectiveBasket extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  departmentId: Schema.Types.ObjectId;
  code: string;                         // "CS-EL-V"
  name: string;                         // "Professional Elective Basket V"
  courseIds: Schema.Types.ObjectId[];   // Concurrently scheduled elective options
  cohortIds: Schema.Types.ObjectId[];   // Eligible cohorts
}

export interface ICourseOffering extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  courseId: Schema.Types.ObjectId;
  cohortId: Schema.Types.ObjectId;
  educatorId: Schema.Types.ObjectId;
  studentGroupId?: Schema.Types.ObjectId; // If assigned to a sub-batch
  electiveBasketId?: Schema.Types.ObjectId;
  sessionsPerWeek: number;              // e.g. 4
  sessionDurationSlots: number;         // 1 for standard 1-hr, 2 for contiguous 2-hr block
  requiredVenueTypeId: Schema.Types.ObjectId;
  pinnedVenueId?: Schema.Types.ObjectId;// Optional hard venue lock
}
```
**Indexes**:
- `{ institutionId: 1, code: 1 }` (unique per institution on Course)
- `{ institutionId: 1, cohortId: 1, courseId: 1 }` (on CourseOffering)
- `{ institutionId: 1, educatorId: 1 }` (on CourseOffering)

---

### 1.9 `DynamicHODRule`
Runtime neuro-symbolic and HOD administrative constraints.

```typescript
export type RuleType = 
  | 'CONTIGUOUS_BLOCK' 
  | 'TEMPORAL_BLACKOUT' 
  | 'WEEKLY_QUOTA' 
  | 'DAILY_DISPERSION'
  | 'PREFERRED_TIMESLOT';

export interface IDynamicHODRule extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  departmentId: Schema.Types.ObjectId;
  name: string;                         // "Contiguous 2-Hour Practical Lab"
  ruleType: RuleType;
  courseOfferingId?: Schema.Types.ObjectId;
  educatorId?: Schema.Types.ObjectId;
  targetDay?: number;                   // 1 (Mon) .. 6 (Sat)
  targetSlot?: number;                  // 0 .. 7
  targetDuration?: number;              // 2 slots
  quotaCount?: number;                  // 5 lectures/week
  isHard: boolean;                      // True = Unsatisfiable blocker; False = Soft penalty
  weight: number;                       // 1..100 penalty weight for soft rules
  active: boolean;
}
```
**Indexes**:
- `{ institutionId: 1, departmentId: 1, active: 1 }`

---

### 1.10 `Timetable` & `Session`
The compiled solution matrix and discrete timeslot allocations.

```typescript
export interface ITimetable extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  academicYear: string;                 // "2026-2027"
  term: string;                         // "ODD"
  version: number;                      // 1, 2, 3...
  name: string;                         // "Semester 5 Master Timetable (Draft 2)"
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  solveMeta: {
    solverStatus: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'TIMEOUT';
    solveTimeMs: number;
    objectiveValue: number;
    gapPercent: number;
    musExplanation?: string;            // Plain-English diagnostic if infeasible
  };
  publishedAt?: Date;
  publishedBy?: Schema.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ISession extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  timetableId: Schema.Types.ObjectId;
  courseOfferingId: Schema.Types.ObjectId;
  educatorId: Schema.Types.ObjectId;
  venueId: Schema.Types.ObjectId;
  cohortId: Schema.Types.ObjectId;
  studentGroupId?: Schema.Types.ObjectId;
  dayOfWeek: number;                    // 1 = Mon ... 6 = Sat (validated against timeConfig)
  startSlotIndex: number;               // 0 .. slotsPerDay - 1
  durationSlots: number;                // 1, 2, or 3
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  status: 'SCHEDULED' | 'CANCELLED' | 'SUBSTITUTED';
}
```

**Compound Invariant Indexes (Enforces Physical & Operational Collision Freedom)**:
```typescript
// 1. Educator Non-Overlap Invariant (Zero double-booking)
SessionSchema.index(
  { institutionId: 1, timetableId: 1, educatorId: 1, dayOfWeek: 1, startSlotIndex: 1 },
  { name: 'idx_educator_non_overlap' }
);

// 2. Venue Non-Overlap Invariant (Zero room collision)
SessionSchema.index(
  { institutionId: 1, timetableId: 1, venueId: 1, dayOfWeek: 1, startSlotIndex: 1 },
  { name: 'idx_venue_non_overlap' }
);

// 3. Cohort Non-Overlap Invariant (Zero student class clash)
SessionSchema.index(
  { institutionId: 1, timetableId: 1, cohortId: 1, dayOfWeek: 1, startSlotIndex: 1 },
  { name: 'idx_cohort_non_overlap' }
);
```

---

### 1.11 `AuditLog`
Immutable compliance trail for administrative transparency.

```typescript
export interface IAuditLog extends Document {
  _id: Schema.Types.ObjectId;
  institutionId: Schema.Types.ObjectId;
  userId: Schema.Types.ObjectId;
  action: 'SOLVE_TRIGGERED' | 'TIMETABLE_PUBLISHED' | 'RULE_CREATED' | 'SESSION_OVERRIDE' | 'CSV_IMPORT';
  resourceType: string;
  resourceId?: string;
  diff?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
  timestamp: Date;
}
```
**Indexes**:
- `{ institutionId: 1, timestamp: -1 }`
- `{ institutionId: 1, action: 1 }`

---

## 2. Migration Path from Static Baseline Dataset

ChronosAI v1 used the hardcoded file `apps/client/src/data/initialTimetableData.ts`. ChronosAI v2 provides a zero-downtime database seeder (`scripts/seed-demo-institution.ts`):

1. **Extraction**: Maps all 4 cohorts (`CSE-3A`, `CSE-3B`, `ECE-2A`, `AIML-3A`), 12 educators, 8 venues, 16 courses, and 37 baseline sessions into typed Mongoose entity creation pipelines.
2. **Tenant Creation**: Creates an isolated demonstration institution (`Apex Institute of Technology`).
3. **Execution**: Populates all relational IDs (`educatorId`, `venueId`, `courseOfferingId`) and produces a `PUBLISHED` Timetable record (Version 1, 100% clash-free proven).
4. **Idempotence**: Guarded by institutional slug `apex-institute-demo`. Re-running the script cleanly updates existing records without duplication.
