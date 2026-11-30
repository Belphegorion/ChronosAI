import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export type GenerationRunStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'OPTIMAL'
  | 'FEASIBLE'
  | 'INFEASIBLE'
  | 'TIMEOUT'
  | 'FAILED'
  | 'CANCELLED';

export interface IGenerationRunDocument extends Document {
  institutionId: Types.ObjectId;
  timetableId?: Types.ObjectId;
  parentTimetableId?: Types.ObjectId;
  triggeredBy?: Types.ObjectId;
  jobId?: string;
  academicYear: string;
  term: string;
  inputHash: string;
  status: GenerationRunStatus;
  timeConfigSnapshot: Record<string, any>;
  constraintsSnapshot: Record<string, any>[];
  entityCountsSnapshot: {
    cohorts: number;
    studentGroups: number;
    educators: number;
    venues: number;
    courses: number;
    offerings: number;
    electiveBaskets: number;
    hodRules: number;
  };
  solverParams: {
    timeLimitSeconds?: number;
    searchWorkers?: number;
    randomSeed?: number;
    relativeGapLimit?: number;
    softConstraintWeights?: Record<string, number>;
    warmStartTimetableId?: string;
    incrementalMode?: boolean;
  };
  metrics: {
    solveTimeMs?: number;
    objectiveValue?: number;
    gapPercent?: number;
    musExplanation?: string;
    conflictingRuleIds?: string[];
  };
  cacheHit: boolean;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const GenerationRunSchema = new Schema<IGenerationRunDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    timetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
    },
    parentTimetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
    },
    triggeredBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    jobId: {
      type: String,
      trim: true,
    },
    academicYear: {
      type: String,
      required: true,
      trim: true,
    },
    term: {
      type: String,
      required: true,
      trim: true,
    },
    inputHash: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: [
        'QUEUED',
        'RUNNING',
        'OPTIMAL',
        'FEASIBLE',
        'INFEASIBLE',
        'TIMEOUT',
        'FAILED',
        'CANCELLED',
      ],
      required: true,
      default: 'QUEUED',
    },
    timeConfigSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    constraintsSnapshot: {
      type: [Schema.Types.Mixed] as any,
      default: [],
    },
    entityCountsSnapshot: {
      cohorts: { type: Number, default: 0, min: 0 },
      studentGroups: { type: Number, default: 0, min: 0 },
      educators: { type: Number, default: 0, min: 0 },
      venues: { type: Number, default: 0, min: 0 },
      courses: { type: Number, default: 0, min: 0 },
      offerings: { type: Number, default: 0, min: 0 },
      electiveBaskets: { type: Number, default: 0, min: 0 },
      hodRules: { type: Number, default: 0, min: 0 },
    },
    solverParams: {
      timeLimitSeconds: { type: Number, min: 1 },
      searchWorkers: { type: Number, min: 1 },
      randomSeed: { type: Number },
      relativeGapLimit: { type: Number, min: 0 },
      softConstraintWeights: { type: Schema.Types.Mixed },
      warmStartTimetableId: { type: String },
      incrementalMode: { type: Boolean, default: false },
    },
    metrics: {
      solveTimeMs: { type: Number, min: 0 },
      objectiveValue: { type: Number },
      gapPercent: { type: Number },
      musExplanation: { type: String },
      conflictingRuleIds: { type: [String], default: [] },
    },
    cacheHit: {
      type: Boolean,
      default: false,
    },
    completedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

GenerationRunSchema.plugin(tenantScopingPlugin);
GenerationRunSchema.index({ institutionId: 1, createdAt: -1 });
GenerationRunSchema.index({ institutionId: 1, inputHash: 1, status: 1 });
GenerationRunSchema.index({ institutionId: 1, timetableId: 1 });

export const GenerationRun: Model<IGenerationRunDocument> = model<IGenerationRunDocument>(
  'GenerationRun',
  GenerationRunSchema
);
