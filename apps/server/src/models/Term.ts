import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { TermStatus, TermType } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';
import { parseDateKeyToUtcDate, formatUtcDateToKey } from '../utils/dateKeys.js';

export interface ITermDocument extends Document {
  institutionId: Types.ObjectId;
  academicYearId: Types.ObjectId;
  name: string;
  code: string;
  type: TermType;
  startDate: Date;
  endDate: Date;
  startDateKey: string;
  endDateKey: string;
  status: TermStatus;
  minTeachingDays: number;
  minTeachingWeeks: number;
  activeTimetableId?: Types.ObjectId;
  dayOrderStartIndex: number;
  complianceSnapshot?: Record<string, any>;
  _migrated0004?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const TermSchema = new Schema<ITermDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    academicYearId: {
      type: Schema.Types.ObjectId,
      ref: 'AcademicYear',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 2,
      maxlength: 30,
    },
    type: {
      type: String,
      enum: ['ODD', 'EVEN', 'ANNUAL', 'SUMMER', 'TRIMESTER'],
      default: 'ODD',
      required: true,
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
      enum: ['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED'],
      default: 'DRAFT',
      required: true,
    },
    minTeachingDays: {
      type: Number,
      required: true,
      default: 90,
      min: 1,
      max: 366,
    },
    minTeachingWeeks: {
      type: Number,
      required: true,
      default: 15,
      min: 1,
      max: 52,
    },
    activeTimetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
    },
    dayOrderStartIndex: {
      type: Number,
      default: 1,
      min: 1,
      max: 7,
    },
    complianceSnapshot: {
      type: Schema.Types.Mixed,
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

TermSchema.pre('validate', function () {
  if (this.startDateKey) {
    this.startDate = parseDateKeyToUtcDate(this.startDateKey);
  } else if (this.startDate) {
    this.startDateKey = formatUtcDateToKey(this.startDate);
  }

  if (this.endDateKey) {
    this.endDate = parseDateKeyToUtcDate(this.endDateKey);
  } else if (this.endDate) {
    this.endDateKey = formatUtcDateToKey(this.endDate);
  }
});

TermSchema.plugin(tenantScopingPlugin);
TermSchema.index({ institutionId: 1, academicYearId: 1, code: 1 }, { unique: true });
TermSchema.index({ institutionId: 1, academicYearId: 1, startDate: 1, endDate: 1 });
TermSchema.index({ institutionId: 1, status: 1, startDate: 1 });

export const Term: Model<ITermDocument> = model<ITermDocument>('Term', TermSchema);
