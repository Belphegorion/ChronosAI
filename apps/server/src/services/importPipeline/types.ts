import type {
  ImportIssueCategory,
  ImportIssueSeverity,
  ImportLayout,
  ImportFieldMapping,
  TimeConfig,
} from '@chronosai/shared-types';

export interface ParsedCell {
  row: number; // 0-indexed
  col: number; // 0-indexed
  cellRef: string; // e.g. B4
  rawText: string;
  formulaInjectionFlag: boolean;
  isMergedMaster: boolean;
  isMergedSlave: boolean;
  rowSpan: number;
  colSpan: number;
}

export interface ParsedMergeSpan {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
  topLeftRef: string;
}

export interface ParsedSheet {
  name: string;
  rowCount: number;
  colCount: number;
  merges: ParsedMergeSpan[];
  rows: ParsedCell[][];
}

export interface ParsedWorkbook {
  format: 'XLSX' | 'CSV' | 'TSV';
  sheets: ParsedSheet[];
  warnings: string[];
}

export interface ImportExtractor {
  readonly name: string;
  supports(format: 'XLSX' | 'CSV' | 'TSV'): boolean;
  extract(buffer: Buffer, filename: string): Promise<ParsedWorkbook>;
}

export interface MappedSlotDraft {
  slotId: string;
  sheet: string;
  row: number;
  col: number;
  cellRef: string;
  rawValue: string;
  cohortRaw: string;
  day: number; // 1..7
  startSlot: number; // 0-indexed
  duration: number; // >= 1
  courseRaw: string;
  courseCodeRaw?: string;
  courseNameRaw?: string;
  educatorRaw: string;
  venueRaw: string;
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  formulaInjectionFlag?: boolean;
}

export interface MergeProposal {
  entityType: 'cohort' | 'educator' | 'course' | 'venue';
  groupKey: string;
  canonicalName: string;
  variants: string[];
  matchedDbId?: string;
  matchedDbCode?: string;
  matchedDbLabel?: string;
  confidence: number;
  confirmed: boolean;
}

export interface TimeConfigProposal {
  days: number[];
  dayStart: string;
  slotMinutes: number;
  slotsPerDay: number;
  breaks: Array<{ afterSlot: number; minutes: number; label: string }>;
  detectedHeaders: string[];
  confidence: number;
}

export interface ReconciliationResult {
  mergeProposals: MergeProposal[];
  proposedTimeConfig: TimeConfigProposal;
  stats: {
    totalSlots: number;
    distinctCohorts: number;
    distinctEducators: number;
    distinctCourses: number;
    distinctVenues: number;
    unconfirmedMergeGroups: number;
  };
}

export interface AuditIssueDraft {
  severity: ImportIssueSeverity;
  category: ImportIssueCategory;
  code: string;
  location: {
    sheet?: string;
    row?: number;
    col?: number;
    cellRef?: string;
    rawValue?: string;
    slotId?: string;
  };
  message: string;
  suggestedFix?: {
    action: string;
    label: string;
    patch?: Record<string, any>;
  };
}

export interface AuditRunOutput {
  score: number;
  errors: number;
  warnings: number;
  infos: number;
  blocked: boolean;
  issues: AuditIssueDraft[];
}

export interface RepairDiffEntry {
  slotId: string;
  courseRaw: string;
  cohortRaw: string;
  educatorRaw: string;
  before: { day: number; startSlot: number; duration: number; venueRaw: string };
  after: { day: number; startSlot: number; duration: number; venueRaw: string };
  changed: boolean;
}

export interface MappingInferenceResult {
  detectedLayout: ImportLayout;
  mapping: ImportFieldMapping;
  aiAssisted: boolean;
  proposedTimeConfig: TimeConfigProposal;
  mappedSlots: MappedSlotDraft[];
  stats: {
    totalSlots: number;
    distinctCohorts: number;
    distinctEducators: number;
    distinctRooms: number;
  };
}

export type PartialTimeConfig = Partial<TimeConfig>;
