import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { AcademicYearStatus, RegulatoryPreset } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';
import { parseDateKeyToUtcDate, formatUtcDateToKey } from '../utils/dateKeys.js';

export interface IAcademicYearDocument extends Document {
  institutionId: Types.ObjectId;
  name: string;
  startDate: Date;
  endDate: Date;
  startDateKey: string;
  endDateKey: string;
  status: AcademicYearStatus;
  minTeachingDays: number;
  regulatoryPreset: RegulatoryPreset;
  _migrated0004?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const AcademicYearSchema = new Schema<IAcademicYearDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 40,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    startDateKey: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'startDateKey must be YYYY-MM-DD'],
    },
    endDateKey: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'endDateKey must be YYYY-MM-DD'],
    },
    status: {
      type: String,
      enum: ['DRAFT', 'ACTIVE', 'ARCHIVED'],
      default: 'DRAFT',
      required: true,
    },
    minTeachingDays: {
      type: Number,
      required: true,
      default: 180,
      min: 1,
      max: 366,
    },
    regulatoryPreset: {
      type: String,
      enum: ['UGC_AICTE_INDIA', 'US_CREDIT_HOUR', 'ECTS_EUROPE', 'CUSTOM'],
      default: 'UGC_AICTE_INDIA',
    },
    _migrated0004: {
      type: Boolean,
      select: false,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

AcademicYearSchema.pre('validate', function () {
  if (this.startDateKey && !this.startDate) {
    this.startDate = parseDateKeyToUtcDate(this.startDateKey);
  } else if (this.startDate && !this.startDateKey) {
    this.startDateKey = formatUtcDateToKey(this.startDate);
  } else if (this.startDateKey) {
    this.startDate = parseDateKeyToUtcDate(this.startDateKey);
  }

  if (this.endDateKey && !this.endDate) {
    this.endDate = parseDateKeyToUtcDate(this.endDateKey);
  } else if (this.endDate && !this.endDateKey) {
    this.endDateKey = formatUtcDateToKey(this.endDate);
  } else if (this.endDateKey) {
    this.endDate = parseDateKeyToUtcDate(this.endDateKey);
  }
});

AcademicYearSchema.plugin(tenantScopingPlugin);
AcademicYearSchema.index({ institutionId: 1, name: 1 }, { unique: true });
AcademicYearSchema.index(
  { institutionId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'ACTIVE' } }
);
AcademicYearSchema.index({ institutionId: 1, startDate: 1, endDate: 1 });

export const AcademicYear: Model<IAcademicYearDocument> = model<IAcademicYearDocument>(
  'AcademicYear',
  AcademicYearSchema
);
