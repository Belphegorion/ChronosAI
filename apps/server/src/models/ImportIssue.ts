import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type {
  ImportIssueCategory,
  ImportIssueResolutionStatus,
  ImportIssueSeverity,
} from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IImportIssueDocument extends Document {
  institutionId: Types.ObjectId;
  importSessionId: Types.ObjectId;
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
  resolutionStatus: ImportIssueResolutionStatus;
  ignoredReason?: string;
  resolvedBy?: Types.ObjectId;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const ImportIssueSchema = new Schema<IImportIssueDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    importSessionId: {
      type: Schema.Types.ObjectId,
      ref: 'ImportSession',
      required: true,
    },
    severity: {
      type: String,
      enum: ['ERROR', 'WARNING', 'INFO'],
      required: true,
    },
    category: {
      type: String,
      enum: [
        'HARD_CONFLICT',
        'STRUCTURAL',
        'WORKLOAD_QUALITY',
        'CALENDAR_FIT',
        'DATA_QUALITY',
      ],
      required: true,
    },
    code: {
      type: String,
      required: true,
      trim: true,
    },
    location: {
      type: Schema.Types.Mixed,
      default: {},
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    suggestedFix: {
      type: Schema.Types.Mixed,
    },
    resolutionStatus: {
      type: String,
      enum: [
        'OPEN',
        'FIXED_INLINE',
        'SUGGESTION_ACCEPTED',
        'IGNORED',
        'RESOLVED_BY_SOLVER',
      ],
      default: 'OPEN',
    },
    ignoredReason: {
      type: String,
      trim: true,
    },
    resolvedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    resolvedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

ImportIssueSchema.plugin(tenantScopingPlugin);
ImportIssueSchema.index({ institutionId: 1, importSessionId: 1, severity: 1, resolutionStatus: 1 });
ImportIssueSchema.index({ institutionId: 1, importSessionId: 1, category: 1 });

export const ImportIssue: Model<IImportIssueDocument> = model<IImportIssueDocument>(
  'ImportIssue',
  ImportIssueSchema
);
