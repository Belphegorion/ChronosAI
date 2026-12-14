export type SessionType = 'LECTURE' | 'PRACTICAL' | 'TUTORIAL' | 'SEMINAR';

export interface Timeslot {
  index: number; // 0..7
  day: number; // 1 = Monday .. 5 = Friday
  dayName: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday';
  startTime: string; // e.g. "09:00"
  endTime: string; // e.g. "10:00"
  isLunch?: boolean;
}

export interface Session {
  id: string;
  courseCode: string; // e.g. "CS301"
  courseName: string; // e.g. "Design & Analysis of Algorithms"
  educatorId: string; // e.g. "FAC-01"
  educatorName: string; // e.g. "Prof. A. Rao"
  venueId: string; // e.g. "LH-101"
  venueName: string; // e.g. "Turing Lecture Hall (LH-101)"
  cohortId: string; // e.g. "CSE-3A"
  cohortName: string; // e.g. "B.Tech CSE Year 3 Section A"
  day: number; // 1..5
  startSlot: number; // 0..7
  duration: number; // 1 for single period, 2 for contiguous 2-hr lab/lecture
  sessionType: SessionType;
  colorTheme?: string;
  isOverridden?: boolean;
  isSubstituted?: boolean;
  coverageStatus?: string;
  overrideReason?: string;
  overriddenRestrictions?: string[];
  overrideDetails?: Record<string, any>;
  rawCourseId?: string;
  rawEducatorId?: string;
  rawVenueId?: string;
  rawCohortId?: string;
}

export interface Cohort {
  id: string;
  name: string;
  code: string;
  department: string;
  semester: number;
  academicYear: string;
  studentCount: number;
  advisor: string;
  roomAnchor: string;
}

export interface ConflictViolation {
  id: string;
  type: 'EDUCATOR_CLASH' | 'VENUE_CLASH' | 'COHORT_CLASH' | 'LUNCH_VIOLATION' | 'OVERLOAD';
  message: string;
  severity: 'HARD' | 'SOFT';
  involvedSessionIds: string[];
}

export interface ConflictAuditReport {
  hasClash: boolean;
  violations: ConflictViolation[];
  evaluatedAt: string;
}

export interface DynamicHODRule {
  id: string;
  title: string;
  ruleType: 'CONTIGUOUS_BLOCK' | 'TEMPORAL_BLACKOUT' | 'WEEKLY_QUOTA' | 'DAILY_DISPERSION' | 'PREFERRED_TIMESLOT';
  description: string;
  courseCode: string;
  targetDay?: number;
  targetSlot?: number;
  targetValue?: number;
  active: boolean;
  isHard: boolean;
  weight?: number;
}

export type PerspectiveMode = 'COHORT' | 'EDUCATOR' | 'VENUE' | 'MASTER';

export type ExportScope = 'ALL_CLASSES' | 'CURRENT_CLASS' | 'CONSOLIDATED';
export type ExportFormat = 'PDF' | 'CSV' | 'JSON';
