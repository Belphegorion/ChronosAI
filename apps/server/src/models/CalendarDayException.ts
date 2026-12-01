import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { CalendarDayExceptionAction } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';
import { parseDateKeyToUtcDate, formatUtcDateToKey } from '../utils/dateKeys.js';

export interface ICalendarDayExceptionDocument extends Document {
  institutionId: Types.ObjectId;
  academicYearId: Types.ObjectId;
  termId?: Types.ObjectId;
  timetableId: Types.ObjectId;
  date: Date;
  dateKey: string;
  action: CalendarDayExceptionAction;
  baseSessionId?: Types.ObjectId;
  courseOfferingId?: Types.ObjectId;
  courseId?: Types.ObjectId;
  cohortId?: Types.ObjectId;
  educatorId?: Types.ObjectId;
  venueId?: Types.ObjectId;
  studentGroupId?: Types.ObjectId;
  startSlotIndex?: number;
  durationSlots?: number;
  sessionType?: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  reason: string;
  calendarEventId?: Types.ObjectId;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const CalendarDayExceptionSchema = new Schema<ICalendarDayExceptionDocument>(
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
    timetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
      required: true,
    },
    date: {
      type: Date,
      required: true,
    },
    dateKey: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'dateKey must be YYYY-MM-DD'],
    },
    action: {
      type: String,
      enum: ['CANCELLED', 'RESCHEDULED', 'SUBSTITUTED', 'COMPENSATORY_ADD'],
      required: true,
    },
    baseSessionId: {
      type: Schema.Types.ObjectId,
    },
    courseOfferingId: {
      type: Schema.Types.ObjectId,
      ref: 'CourseOffering',
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
    },
    cohortId: {
      type: Schema.Types.ObjectId,
      ref: 'Cohort',
    },
    educatorId: {
      type: Schema.Types.ObjectId,
      ref: 'Educator',
    },
    venueId: {
      type: Schema.Types.ObjectId,
      ref: 'Venue',
    },
    studentGroupId: {
      type: Schema.Types.ObjectId,
      ref: 'StudentGroup',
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
    },
    sessionType: {
      type: String,
      enum: ['LECTURE', 'TUTORIAL', 'PRACTICAL'],
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    calendarEventId: {
      type: Schema.Types.ObjectId,
      ref: 'CalendarEvent',
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

CalendarDayExceptionSchema.pre('validate', function () {
  if (this.dateKey) {
    this.date = parseDateKeyToUtcDate(this.dateKey);
  } else if (this.date) {
    this.dateKey = formatUtcDateToKey(this.date);
  }
});

CalendarDayExceptionSchema.plugin(tenantScopingPlugin);
CalendarDayExceptionSchema.index({ institutionId: 1, timetableId: 1, date: 1 });
CalendarDayExceptionSchema.index({ institutionId: 1, educatorId: 1, date: 1 });
CalendarDayExceptionSchema.index({ institutionId: 1, cohortId: 1, date: 1 });
CalendarDayExceptionSchema.index(
  { institutionId: 1, timetableId: 1, dateKey: 1, baseSessionId: 1 },
  { unique: true, partialFilterExpression: { baseSessionId: { $type: 'objectId' } } }
);

export const CalendarDayException: Model<ICalendarDayExceptionDocument> =
  model<ICalendarDayExceptionDocument>('CalendarDayException', CalendarDayExceptionSchema);
