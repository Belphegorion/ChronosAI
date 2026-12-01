import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { CalendarEventScope, ExamTimetableStatus, ExamType } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';
import { parseDateKeyToUtcDate, formatUtcDateToKey } from '../utils/dateKeys.js';

export interface IExamSessionEntry {
  _id?: Types.ObjectId;
  dateKey: string;
  startTime: string;
  endTime: string;
  shiftLabel?: string;
  courseId?: Types.ObjectId;
  courseCode: string;
  courseName: string;
  cohortIds: Types.ObjectId[];
  venueIds: Types.ObjectId[];
  invigilatorIds: Types.ObjectId[];
  examType: ExamType;
  notes?: string;
}

export interface IExamTimetableDocument extends Document {
  institutionId: Types.ObjectId;
  academicYearId: Types.ObjectId;
  termId?: Types.ObjectId;
  calendarEventId?: Types.ObjectId;
  name: string;
  examType: ExamType;
  startDate: Date;
  endDate: Date;
  startDateKey: string;
  endDateKey: string;
  status: ExamTimetableStatus;
  suspendRegularClasses: boolean;
  blackoutVenues: boolean;
  blackoutEducators: boolean;
  scope: CalendarEventScope;
  scopeIds: Types.ObjectId[];
  entries: IExamSessionEntry[];
  createdBy?: Types.ObjectId;
  publishedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ExamSessionEntrySchema = new Schema<IExamSessionEntry>(
  {
    dateKey: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'dateKey must be YYYY-MM-DD'],
    },
    startTime: {
      type: String,
      required: true,
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, 'startTime must be HH:mm'],
    },
    endTime: {
      type: String,
      required: true,
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, 'endTime must be HH:mm'],
    },
    shiftLabel: { type: String, trim: true, maxlength: 60 },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course' },
    courseCode: { type: String, required: true, trim: true, maxlength: 40 },
    courseName: { type: String, required: true, trim: true, maxlength: 140 },
    cohortIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Cohort' }], default: [] },
    venueIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Venue' }], default: [] },
    invigilatorIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Educator' }], default: [] },
    examType: {
      type: String,
      enum: ['MID_SEM', 'END_SEM', 'PRACTICAL', 'INTERNAL', 'REMEDIAL'],
      default: 'MID_SEM',
    },
    notes: { type: String, trim: true, maxlength: 300 },
  },
  { _id: true }
);

export const ExamTimetableSchema = new Schema<IExamTimetableDocument>(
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
    calendarEventId: {
      type: Schema.Types.ObjectId,
      ref: 'CalendarEvent',
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    examType: {
      type: String,
      enum: ['MID_SEM', 'END_SEM', 'PRACTICAL', 'INTERNAL', 'REMEDIAL'],
      default: 'MID_SEM',
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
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
      enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
      default: 'DRAFT',
    },
    suspendRegularClasses: { type: Boolean, default: true },
    blackoutVenues: { type: Boolean, default: true },
    blackoutEducators: { type: Boolean, default: false },
    scope: {
      type: String,
      enum: ['INSTITUTE', 'DEPARTMENT', 'ACADEMIC_YEAR', 'COHORT'],
      default: 'INSTITUTE',
    },
    scopeIds: {
      type: [Schema.Types.ObjectId],
      default: [],
    },
    entries: {
      type: [ExamSessionEntrySchema],
      default: [],
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    publishedAt: { type: Date },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

ExamTimetableSchema.pre('validate', function () {
  if (this.startDateKey) this.startDate = parseDateKeyToUtcDate(this.startDateKey);
  else if (this.startDate) this.startDateKey = formatUtcDateToKey(this.startDate);

  if (this.endDateKey) this.endDate = parseDateKeyToUtcDate(this.endDateKey);
  else if (this.endDate) this.endDateKey = formatUtcDateToKey(this.endDate);
});

ExamTimetableSchema.plugin(tenantScopingPlugin);
ExamTimetableSchema.index({ institutionId: 1, academicYearId: 1, startDate: 1, endDate: 1 });
ExamTimetableSchema.index({ institutionId: 1, status: 1, startDate: 1 });

export const ExamTimetable: Model<IExamTimetableDocument> = model<IExamTimetableDocument>(
  'ExamTimetable',
  ExamTimetableSchema
);
