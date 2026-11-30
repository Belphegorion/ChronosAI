import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export type AIConstraintVerdict = 'ACCEPTED' | 'REJECTED' | 'UNSUPPORTED' | 'ERROR';

export interface IAIConstraintAuditDocument extends Document {
  institutionId: Types.ObjectId;
  departmentId: Types.ObjectId;
  userId?: Types.ObjectId;
  promptHash: string;
  rawPrompt: string;
  sanitizedPrompt: string;
  promptVersion: string;
  modelVersion: string;
  mode: 'LLM' | 'DETERMINISTIC' | 'CACHE' | 'FALLBACK';
  rawModelOutput?: string;
  parsedOutput?: Record<string, any>;
  validatedSpec?: Record<string, any>;
  verdict: AIConstraintVerdict;
  rejectionReason?: string;
  feasibilityChecked: boolean;
  feasibilityPassed?: boolean;
  latencyMs: number;
  tokenUsage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  ruleId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const AIConstraintAuditSchema = new Schema<IAIConstraintAuditDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    promptHash: {
      type: String,
      required: true,
      trim: true,
    },
    rawPrompt: {
      type: String,
      required: true,
      maxlength: 2000,
    },
    sanitizedPrompt: {
      type: String,
      required: true,
      maxlength: 2000,
    },
    promptVersion: {
      type: String,
      required: true,
      trim: true,
    },
    modelVersion: {
      type: String,
      required: true,
      trim: true,
    },
    mode: {
      type: String,
      enum: ['LLM', 'DETERMINISTIC', 'CACHE', 'FALLBACK'],
      required: true,
    },
    rawModelOutput: {
      type: String,
    },
    parsedOutput: {
      type: Schema.Types.Mixed,
    },
    validatedSpec: {
      type: Schema.Types.Mixed,
    },
    verdict: {
      type: String,
      enum: ['ACCEPTED', 'REJECTED', 'UNSUPPORTED', 'ERROR'],
      required: true,
    },
    rejectionReason: {
      type: String,
    },
    feasibilityChecked: {
      type: Boolean,
      default: false,
    },
    feasibilityPassed: {
      type: Boolean,
    },
    latencyMs: {
      type: Number,
      default: 0,
      min: 0,
    },
    tokenUsage: {
      promptTokens: { type: Number, min: 0 },
      completionTokens: { type: Number, min: 0 },
      totalTokens: { type: Number, min: 0 },
    },
    ruleId: {
      type: Schema.Types.ObjectId,
      ref: 'DynamicHODRule',
    },
  },
  {
    timestamps: true,
  }
);

AIConstraintAuditSchema.plugin(tenantScopingPlugin);
AIConstraintAuditSchema.index({ institutionId: 1, promptHash: 1, createdAt: -1 });
AIConstraintAuditSchema.index({ institutionId: 1, departmentId: 1, createdAt: -1 });

export const AIConstraintAudit: Model<IAIConstraintAuditDocument> =
  model<IAIConstraintAuditDocument>('AIConstraintAudit', AIConstraintAuditSchema);
