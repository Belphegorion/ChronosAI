import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { SubstitutionStatus } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ISubstitutionAssignmentDocument extends Document {
  institutionId: Types.ObjectId;
  timetableId: Types.ObjectId;
  leaveRequestId: Types.ObjectId;
  leaveEducatorId: Types.ObjectId;
  departmentId: Types.ObjectId;
  dateKey: string;
  date: Date;
  day: number;
  period: number;
  sessionDuration: number;
  sessionId: Types.ObjectId;
  courseId: Types.ObjectId;
  cohortId: Types.ObjectId;
  venueId: Types.ObjectId;
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  substituteEducatorId?: Types.ObjectId;
  assignmentSource?: 'PEER_PROPOSED' | 'HOD_ASSIGNED' | 'AUTO_SUGGESTED';
  status: SubstitutionStatus;
  assignedByUserId?: Types.ObjectId;
  assignedAt?: Date;
  notes?: string;
  calendarDayExceptionId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const SubstitutionAssignmentSchema = new Schema<ISubstitutionAssignmentDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    timetableId: { type: Schema.Types.ObjectId, ref: 'Timetable', required: true },
    leaveRequestId: { type: Schema.Types.ObjectId, ref: 'LeaveRequest', required: true },
    leaveEducatorId: { type: Schema.Types.ObjectId, ref: 'Educator', required: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    dateKey: { type: String, required: true },
    date: { type: Date, required: true },
    day: { type: Number, required: true, min: 1, max: 7 },
    period: { type: Number, required: true, min: 0, max: 15 },
    sessionDuration: { type: Number, required: true, min: 1, max: 8, default: 1 },
    sessionId: { type: Schema.Types.ObjectId, required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    cohortId: { type: Schema.Types.ObjectId, ref: 'Cohort', required: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true },
    sessionType: {
      type: String,
      enum: ['LECTURE', 'TUTORIAL', 'PRACTICAL'],
      default: 'LECTURE',
    },
    substituteEducatorId: { type: Schema.Types.ObjectId, ref: 'Educator' },
    assignmentSource: {
      type: String,
      enum: ['PEER_PROPOSED', 'HOD_ASSIGNED', 'AUTO_SUGGESTED'],
    },
    status: {
      type: String,
      enum: ['UNASSIGNED', 'PROPOSED', 'ASSIGNED', 'DECLINED', 'CANCELLED', 'COMPLETED'],
      default: 'UNASSIGNED',
    },
    assignedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    assignedAt: { type: Date },
    notes: { type: String, trim: true, maxlength: 300 },
    calendarDayExceptionId: { type: Schema.Types.ObjectId, ref: 'CalendarDayException' },
  },
  { timestamps: true }
);

SubstitutionAssignmentSchema.plugin(tenantScopingPlugin);
SubstitutionAssignmentSchema.index(
  { institutionId: 1, leaveRequestId: 1, dateKey: 1, sessionId: 1 },
  { unique: true }
);
SubstitutionAssignmentSchema.index(
  { institutionId: 1, substituteEducatorId: 1, dateKey: 1, period: 1 },
  {
    unique: true,
    partialFilterExpression: {
      substituteEducatorId: { $exists: true },
      status: { $in: ['PROPOSED', 'ASSIGNED', 'COMPLETED'] },
    },
  }
);
SubstitutionAssignmentSchema.index({ institutionId: 1, dateKey: 1, status: 1 });
SubstitutionAssignmentSchema.index({ institutionId: 1, leaveEducatorId: 1, dateKey: 1 });

export const SubstitutionAssignment: Model<ISubstitutionAssignmentDocument> = model<ISubstitutionAssignmentDocument>(
  'SubstitutionAssignment',
  SubstitutionAssignmentSchema
);
