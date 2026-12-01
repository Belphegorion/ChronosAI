import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type {
  CalendarConfirmationStatus,
  CalendarEventScope,
  CalendarEventSource,
  CalendarEventType,
  CalendarOverrideConfig,
  CalendarRecurrence,
} from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';
import { parseDateKeyToUtcDate, formatUtcDateToKey } from '../utils/dateKeys.js';

export interface ICalendarEventDocument extends Document {
  institutionId: Types.ObjectId;
  academicYearId: Types.ObjectId;
  termId?: Types.ObjectId;
  title: string;
  description?: string;
  type: CalendarEventType;
  startDate: Date;
  endDate: Date;
  startDateKey: string;
  endDateKey: string;
  affectsTeaching: boolean;
  scope: CalendarEventScope;
  scopeIds: Types.ObjectId[];
  recurrence?: CalendarRecurrence;
  overrideConfig?: CalendarOverrideConfig;
  source: CalendarEventSource;
  confirmationStatus: CalendarConfirmationStatus;
  isLunarTentative: boolean;
  importBatchId?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const RecurrenceSchema = new Schema(
  {
    freq: {
      type: String,
      enum: ['NONE', 'WEEKLY', 'MONTHLY_NTH_WEEKDAY', 'YEARLY_FIXED'],
      default: 'NONE',
    },
    interval: { type: Number, default: 1, min: 1, max: 12 },
    byWeekDay: { type: [Number], default: [] },
    nth: { type: Number, min: -1, max: 5 },
    untilDateKey: { type: String },
    exDates: { type: [String], default: [] },
  },
  { _id: false }
);

const OverrideConfigSchema = new Schema(
  {
    followDayOfWeek: { type: Number, min: 1, max: 7 },
    followDayOrder: { type: Number, min: 1, max: 7 },
    maxSlotCount: { type: Number, min: 1, max: 16 },
    blackoutVenues: { type: Boolean, default: false },
    blackoutEducators: { type: Boolean, default: false },
  },
  { _id: false }
);

export const CalendarEventSchema = new Schema<ICalendarEventDocument>(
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
    termId: {
      type: Schema.Types.ObjectId,
      ref: 'Term',
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    type: {
      type: String,
      enum: [
        'HOLIDAY',
        'RESTRICTED_HOLIDAY',
        'EXAM',
        'VACATION',
        'INSTITUTE_EVENT',
        'WORKING_DAY_OVERRIDE',
        'COMPENSATORY_DAY',
      ],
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
    affectsTeaching: {
      type: Boolean,
      default: true,
    },
    scope: {
      type: String,
      enum: ['INSTITUTE', 'DEPARTMENT', 'ACADEMIC_YEAR', 'COHORT'],
      default: 'INSTITUTE',
      required: true,
    },
    scopeIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    recurrence: {
      type: RecurrenceSchema,
      default: () => ({ freq: 'NONE', interval: 1, exDates: [] }),
    },
    overrideConfig: {
      type: OverrideConfigSchema,
    },
    source: {
      type: String,
      enum: ['MANUAL', 'IMPORT', 'SUGGESTED', 'EXAM_TIMETABLE'],
      default: 'MANUAL',
    },
    confirmationStatus: {
      type: String,
      enum: ['CONFIRMED', 'PENDING_REVIEW'],
      default: 'CONFIRMED',
    },
    isLunarTentative: {
      type: Boolean,
      default: false,
    },
    importBatchId: {
      type: String,
      trim: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

CalendarEventSchema.pre('validate', function () {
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

  if (this.affectsTeaching === undefined || this.affectsTeaching === null) {
    this.affectsTeaching = this.type !== 'RESTRICTED_HOLIDAY';
  }
});

CalendarEventSchema.plugin(tenantScopingPlugin);
CalendarEventSchema.index({ institutionId: 1, academicYearId: 1, startDate: 1, endDate: 1 });
CalendarEventSchema.index({ institutionId: 1, confirmationStatus: 1, type: 1, startDate: 1 });
CalendarEventSchema.index({ institutionId: 1, 'recurrence.freq': 1, academicYearId: 1 });

export const CalendarEvent: Model<ICalendarEventDocument> = model<ICalendarEventDocument>(
  'CalendarEvent',
  CalendarEventSchema
);
