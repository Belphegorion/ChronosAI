import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { ImportLayout, ImportSessionStatus } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IImportSessionDocument extends Document {
  institutionId: Types.ObjectId;
  uploadedBy: Types.ObjectId;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  fileSha256: string;
  storagePath?: string;
  retentionExpiresAt: Date;
  status: ImportSessionStatus;
  progress: number;
  detectedLayout: ImportLayout;
  sheetMetadata: Array<{
    name: string;
    rowCount: number;
    colCount: number;
    mergedCount: number;
  }>;
  parsedWorkbook?: Record<string, any>;
  mappingConfig?: Record<string, any>;
  aiAssisted: boolean;
  proposedTimeConfig?: Record<string, any>;
  entityReconciliation?: Record<string, any>;
  mappedSlots?: Array<Record<string, any>>;
  parsedPreviewStats?: {
    totalSlots: number;
    distinctCohorts: number;
    distinctEducators: number;
    distinctRooms: number;
  };
  auditSummary?: {
    score: number;
    errors: number;
    warnings: number;
    infos: number;
    blocked: boolean;
  };
  repairProposal?: Record<string, any>;
  committedTimetableId?: Types.ObjectId;
  createdEntityLedger?: {
    departmentIds: string[];
    programIds: string[];
    cohortIds: string[];
    venueTypeIds: string[];
    venueIds: string[];
    educatorIds: string[];
    courseIds: string[];
    offeringIds: string[];
    timetableId?: string;
  };
  previousInstitutionSnapshot?: Record<string, any>;
  errorDetail?: string;
  createdAt: Date;
  updatedAt: Date;
}

export const ImportSessionSchema = new Schema<IImportSessionDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    originalFilename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 260,
    },
    mimeType: {
      type: String,
      required: true,
      trim: true,
    },
    fileSizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    fileSha256: {
      type: String,
      required: true,
      trim: true,
    },
    storagePath: {
      type: String,
      trim: true,
    },
    retentionExpiresAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: [
        'UPLOADED',
        'PROCESSING',
        'MAPPED',
        'RECONCILED',
        'AUDITED',
        'COMMITTED',
        'ROLLED_BACK',
        'CANCELLED',
        'FAILED',
      ],
      default: 'UPLOADED',
    },
    progress: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    detectedLayout: {
      type: String,
      enum: ['FLAT_LIST', 'CLASS_GRID', 'EDUCATOR_GRID', 'VENUE_GRID', 'UNKNOWN'],
      default: 'UNKNOWN',
    },
    sheetMetadata: {
      type: [
        {
          name: String,
          rowCount: Number,
          colCount: Number,
          mergedCount: Number,
        },
      ],
      default: [],
    },
    parsedWorkbook: {
      type: Schema.Types.Mixed,
    },
    mappingConfig: {
      type: Schema.Types.Mixed,
    },
    aiAssisted: {
      type: Boolean,
      default: false,
    },
    proposedTimeConfig: {
      type: Schema.Types.Mixed,
    },
    entityReconciliation: {
      type: Schema.Types.Mixed,
    },
    mappedSlots: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    parsedPreviewStats: {
      type: Schema.Types.Mixed,
    },
    auditSummary: {
      type: Schema.Types.Mixed,
    },
    repairProposal: {
      type: Schema.Types.Mixed,
    },
    committedTimetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
    },
    createdEntityLedger: {
      type: Schema.Types.Mixed,
    },
    previousInstitutionSnapshot: {
      type: Schema.Types.Mixed,
    },
    errorDetail: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

ImportSessionSchema.plugin(tenantScopingPlugin);
ImportSessionSchema.index({ institutionId: 1, createdAt: -1 });
ImportSessionSchema.index({ institutionId: 1, fileSha256: 1, status: 1 });
ImportSessionSchema.index({ retentionExpiresAt: 1 });

export const ImportSession: Model<IImportSessionDocument> = model<IImportSessionDocument>(
  'ImportSession',
  ImportSessionSchema
);
