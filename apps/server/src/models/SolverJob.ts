import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export type SolverJobStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'TIMED_OUT';

export interface ISolverJobDocument extends Document {
  jobId: string;
  institutionId: Types.ObjectId;
  requestedBy?: Types.ObjectId;
  idempotencyKey?: string;
  inputHash: string;
  academicYear: string;
  term: string;
  status: SolverJobStatus;
  progress: number;
  phase: string;
  solverWorkerJobId?: string;
  solverParams?: Record<string, any>;
  timetableId?: Types.ObjectId;
  generationRunId?: Types.ObjectId;
  cacheHit: boolean;
  error?: {
    type?: string;
    title?: string;
    status?: number;
    detail?: string;
    musExplanation?: string;
    conflictingRuleIds?: string[];
  };
  startedAt?: Date;
  completedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const SolverJobSchema = new Schema<ISolverJobDocument>(
  {
    jobId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    idempotencyKey: {
      type: String,
      trim: true,
    },
    inputHash: {
      type: String,
      required: true,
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
    status: {
      type: String,
      enum: ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT'],
      required: true,
      default: 'QUEUED',
    },
    progress: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    phase: {
      type: String,
      default: 'QUEUED',
      trim: true,
    },
    solverWorkerJobId: {
      type: String,
      trim: true,
    },
    solverParams: {
      type: Schema.Types.Mixed,
    },
    timetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
    },
    generationRunId: {
      type: Schema.Types.ObjectId,
      ref: 'GenerationRun',
    },
    cacheHit: {
      type: Boolean,
      default: false,
    },
    error: {
      type: Schema.Types.Mixed,
    },
    startedAt: {
      type: Date,
    },
    completedAt: {
      type: Date,
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  },
  {
    timestamps: true,
  }
);

SolverJobSchema.plugin(tenantScopingPlugin);
SolverJobSchema.index({ institutionId: 1, status: 1, createdAt: -1 });
SolverJobSchema.index({ institutionId: 1, inputHash: 1, status: 1 });
SolverJobSchema.index(
  { institutionId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
SolverJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SolverJob: Model<ISolverJobDocument> = model<ISolverJobDocument>(
  'SolverJob',
  SolverJobSchema
);
