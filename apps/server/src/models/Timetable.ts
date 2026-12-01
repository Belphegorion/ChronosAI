import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ITimetableSession {
  _id?: Types.ObjectId;
  id?: string;
  courseOfferingId?: Types.ObjectId;
  courseId: Types.ObjectId;
  cohortId: Types.ObjectId;
  educatorId: Types.ObjectId;
  venueId: Types.ObjectId;
  studentGroupId?: Types.ObjectId;
  day: number;
  slot: number;
  duration: number;
  dayOfWeek?: number;
  startSlotIndex?: number;
  durationSlots?: number;
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  isOverridden?: boolean;
  overrideReason?: string;
  overriddenRestrictions?: string[];
  overrideDetails?: Record<string, any>;
}

export interface ITimetableMetrics {
  solverStatus: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'TIMEOUT';
  solveTimeMs: number;
  objectiveValue?: number;
  gapPercent?: number;
  musExplanation?: string;
}

export interface ITimetableDocument extends Document {
  institutionId: Types.ObjectId;
  academicYear: string;
  term: string;
  academicYearId?: Types.ObjectId;
  termId?: Types.ObjectId;
  origin: 'SOLVER' | 'IMPORT' | 'MANUAL';
  importSessionId?: Types.ObjectId;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  version: number;
  publishedAt?: Date;
  publishedBy?: Types.ObjectId;
  archivedAt?: Date;
  archivedBy?: Types.ObjectId;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
  generationRunId?: Types.ObjectId;
  parentTimetableId?: Types.ObjectId;
  sessions: ITimetableSession[];
  metrics: ITimetableMetrics;
  musExplanation?: string;
  conflictingRuleIds?: string[];
  createdAt: Date;
  updatedAt: Date;
}

const TimetableSessionSchema = new Schema<ITimetableSession>(
  {
    courseOfferingId: {
      type: Schema.Types.ObjectId,
      ref: 'CourseOffering',
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },
    cohortId: {
      type: Schema.Types.ObjectId,
      ref: 'Cohort',
      required: true,
    },
    educatorId: {
      type: Schema.Types.ObjectId,
      ref: 'Educator',
      required: true,
    },
    venueId: {
      type: Schema.Types.ObjectId,
      ref: 'Venue',
      required: true,
    },
    studentGroupId: {
      type: Schema.Types.ObjectId,
      ref: 'StudentGroup',
    },
    day: {
      type: Number,
      required: true,
      min: 1,
      max: 7,
    },
    slot: {
      type: Number,
      required: true,
      min: 0,
      max: 15,
    },
    duration: {
      type: Number,
      required: true,
      min: 1,
      max: 8,
      default: 1,
    },
    dayOfWeek: {
      type: Number,
      min: 1,
      max: 7,
    },
    startSlotIndex: {
      type: Number,
      min: 0,
      max: 15,
    },
    durationSlots: {
      type: Number,
      min: 1,
      max: 8,
      default: 1,
    },
    sessionType: {
      type: String,
      enum: ['LECTURE', 'TUTORIAL', 'PRACTICAL'],
      default: 'LECTURE',
    },
    isOverridden: {
      type: Boolean,
      default: false,
    },
    overrideReason: {
      type: String,
      trim: true,
      default: '',
    },
    overriddenRestrictions: {
      type: [String],
      default: [],
    },
    overrideDetails: {
      type: Schema.Types.Mixed,
    },
  },
  { _id: true }
);

export const TimetableSchema = new Schema<ITimetableDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    academicYear: {
      type: String,
      required: true,
      trim: true,
    },
    term: {
      type: String,
      required: true,
      default: 'ODD',
      trim: true,
    },
    academicYearId: {
      type: Schema.Types.ObjectId,
      ref: 'AcademicYear',
    },
    termId: {
      type: Schema.Types.ObjectId,
      ref: 'Term',
    },
    origin: {
      type: String,
      enum: ['SOLVER', 'IMPORT', 'MANUAL'],
      default: 'SOLVER',
    },
    importSessionId: {
      type: Schema.Types.ObjectId,
      ref: 'ImportSession',
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
      default: 'DRAFT',
      required: true,
    },
    version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    publishedAt: {
      type: Date,
    },
    publishedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    archivedAt: {
      type: Date,
    },
    archivedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    deletedAt: {
      type: Date,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    generationRunId: {
      type: Schema.Types.ObjectId,
      ref: 'GenerationRun',
    },
    parentTimetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
    },
    sessions: [TimetableSessionSchema],
    metrics: {
      solverStatus: {
        type: String,
        enum: ['OPTIMAL', 'FEASIBLE', 'INFEASIBLE', 'TIMEOUT'],
        default: 'FEASIBLE',
      },
      solveTimeMs: {
        type: Number,
        default: 0,
        min: 0,
      },
      objectiveValue: {
        type: Number,
        default: 0,
      },
      gapPercent: {
        type: Number,
        default: 0,
      },
      musExplanation: {
        type: String,
      },
    },
    musExplanation: {
      type: String,
    },
    conflictingRuleIds: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

TimetableSchema.pre('validate', function () {
  if (Array.isArray(this.sessions)) {
    for (const s of this.sessions) {
      if (typeof s.day === 'number') s.dayOfWeek = s.day;
      else if (typeof s.dayOfWeek === 'number') s.day = s.dayOfWeek;

      if (typeof s.slot === 'number') s.startSlotIndex = s.slot;
      else if (typeof s.startSlotIndex === 'number') s.slot = s.startSlotIndex;

      if (typeof s.duration === 'number') s.durationSlots = s.duration;
      else if (typeof s.durationSlots === 'number') s.duration = s.durationSlots;
    }
  }
  const topMus = this.musExplanation;
  const metricMus = this.metrics?.musExplanation;
  if (topMus && !metricMus && this.metrics) {
    this.metrics.musExplanation = topMus;
  } else if (metricMus && !topMus) {
    this.musExplanation = metricMus;
  }
  if (this.status === 'ARCHIVED' && !this.archivedAt) {
    this.archivedAt = new Date();
  }
});

TimetableSchema.plugin(tenantScopingPlugin);
TimetableSchema.index({ institutionId: 1, status: 1, publishedAt: -1, version: -1, createdAt: -1 });
TimetableSchema.index({ institutionId: 1, createdAt: -1 });
TimetableSchema.index({ institutionId: 1, version: -1, createdAt: -1 });
TimetableSchema.index({ institutionId: 1, academicYear: 1, term: 1, version: -1 });

export const Timetable: Model<ITimetableDocument> = model<ITimetableDocument>(
  'Timetable',
  TimetableSchema
);
