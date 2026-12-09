import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type {
  HalfDaySession,
  LeaveApproverRole,
  LeaveDurationMode,
  LeaveRequestStatus,
  PeerAcceptanceStatus,
} from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ILeaveDayBreakdownEntry {
  dateKey: string;
  dayStatus: string;
  baseWeight: number;
  countedWeight: number;
  reason:
    | 'WORKING_DAY'
    | 'HALF_WORKING_DAY'
    | 'HOLIDAY_EXCLUDED'
    | 'WEEKLY_OFF_EXCLUDED'
    | 'SANDWICH_HOLIDAY'
    | 'SANDWICH_WEEKLY_OFF'
    | 'EXAM_DAY'
    | 'PERIOD_WISE';
  impactSlotCount: number;
}

export interface ILeaveAttachmentMeta {
  attachmentId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  uploadedAt: Date;
}

export interface ILeaveApprovalStep {
  stepRole: LeaveApproverRole;
  decision: 'APPROVED' | 'REJECTED';
  decidedByUserId: Types.ObjectId;
  decidedAt: Date;
  remarks?: string;
}

export interface ILeaveRequestDocument extends Document {
  institutionId: Types.ObjectId;
  academicYearId: Types.ObjectId;
  termId?: Types.ObjectId;
  educatorId: Types.ObjectId;
  departmentId: Types.ObjectId;
  submittedByUserId: Types.ObjectId;
  leaveCode: string;
  policyId: Types.ObjectId;
  fromDateKey: string;
  toDateKey: string;
  startDate: Date;
  endDate: Date;
  durationMode: LeaveDurationMode;
  halfDaySession?: HalfDaySession;
  periodSelections?: Array<{ dateKey: string; periods: number[] }>;
  dayBreakdown: ILeaveDayBreakdownEntry[];
  countedDays: number;
  reason: string;
  contactDuringLeave?: string;
  attachments: ILeaveAttachmentMeta[];
  proposedSubstituteEducatorId?: Types.ObjectId;
  peerAcceptanceStatus: PeerAcceptanceStatus;
  peerRespondedAt?: Date;
  peerNote?: string;
  status: LeaveRequestStatus;
  currentApproverRole?: LeaveApproverRole;
  fallbackApproverUserId?: Types.ObjectId;
  approvals: ILeaveApprovalStep[];
  impactedSessionCount: number;
  coveredSessionCount: number;
  cancellationReason?: string;
  cancelledAt?: Date;
  cancelledByUserId?: Types.ObjectId;
  idempotencyKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AttachmentSchema = new Schema<ILeaveAttachmentMeta>(
  {
    attachmentId: { type: String, required: true },
    fileName: { type: String, required: true, trim: true, maxlength: 180 },
    mimeType: { type: String, required: true, trim: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    storageKey: { type: String, required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const DayBreakdownSchema = new Schema<ILeaveDayBreakdownEntry>(
  {
    dateKey: { type: String, required: true },
    dayStatus: { type: String, required: true },
    baseWeight: { type: Number, required: true },
    countedWeight: { type: Number, required: true },
    reason: {
      type: String,
      enum: [
        'WORKING_DAY',
        'HALF_WORKING_DAY',
        'HOLIDAY_EXCLUDED',
        'WEEKLY_OFF_EXCLUDED',
        'SANDWICH_HOLIDAY',
        'SANDWICH_WEEKLY_OFF',
        'EXAM_DAY',
        'PERIOD_WISE',
      ],
      required: true,
    },
    impactSlotCount: { type: Number, required: true, default: 0 },
  },
  { _id: false }
);

const ApprovalStepSchema = new Schema<ILeaveApprovalStep>(
  {
    stepRole: { type: String, enum: ['HOD', 'ADMIN'], required: true },
    decision: { type: String, enum: ['APPROVED', 'REJECTED'], required: true },
    decidedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    decidedAt: { type: Date, required: true, default: Date.now },
    remarks: { type: String, trim: true, maxlength: 500 },
  },
  { _id: false }
);

export const LeaveRequestSchema = new Schema<ILeaveRequestDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    termId: { type: Schema.Types.ObjectId, ref: 'Term' },
    educatorId: { type: Schema.Types.ObjectId, ref: 'Educator', required: true },
    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    submittedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    leaveCode: { type: String, required: true, uppercase: true, trim: true },
    policyId: { type: Schema.Types.ObjectId, ref: 'LeavePolicyConfig', required: true },
    fromDateKey: { type: String, required: true },
    toDateKey: { type: String, required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    durationMode: {
      type: String,
      enum: ['FULL_DAY', 'HALF_DAY', 'PERIOD_WISE'],
      default: 'FULL_DAY',
    },
    halfDaySession: { type: String, enum: ['FIRST_HALF', 'SECOND_HALF'] },
    periodSelections: {
      type: [
        new Schema(
          {
            dateKey: { type: String, required: true },
            periods: { type: [Number], required: true },
          },
          { _id: false }
        ),
      ],
      default: undefined,
    },
    dayBreakdown: { type: [DayBreakdownSchema], default: [] },
    countedDays: { type: Number, required: true, min: 0 },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    contactDuringLeave: { type: String, trim: true, maxlength: 120 },
    attachments: { type: [AttachmentSchema], default: [] },
    proposedSubstituteEducatorId: { type: Schema.Types.ObjectId, ref: 'Educator' },
    peerAcceptanceStatus: {
      type: String,
      enum: ['NOT_APPLICABLE', 'PENDING_PEER', 'ACCEPTED', 'DECLINED'],
      default: 'NOT_APPLICABLE',
    },
    peerRespondedAt: { type: Date },
    peerNote: { type: String, trim: true, maxlength: 300 },
    status: {
      type: String,
      enum: [
        'PENDING_PEER',
        'PENDING_HOD',
        'PENDING_ADMIN',
        'APPROVED',
        'REJECTED',
        'CANCELLED',
        'WITHDRAWN',
      ],
      default: 'PENDING_HOD',
    },
    currentApproverRole: { type: String, enum: ['HOD', 'ADMIN'] },
    fallbackApproverUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    approvals: { type: [ApprovalStepSchema], default: [] },
    impactedSessionCount: { type: Number, default: 0, min: 0 },
    coveredSessionCount: { type: Number, default: 0, min: 0 },
    cancellationReason: { type: String, trim: true, maxlength: 500 },
    cancelledAt: { type: Date },
    cancelledByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    idempotencyKey: { type: String, trim: true, maxlength: 80 },
  },
  { timestamps: true }
);

LeaveRequestSchema.plugin(tenantScopingPlugin);
LeaveRequestSchema.index({ institutionId: 1, educatorId: 1, fromDateKey: 1, toDateKey: 1, status: 1 });
LeaveRequestSchema.index({ institutionId: 1, departmentId: 1, status: 1, createdAt: -1 });
LeaveRequestSchema.index({ institutionId: 1, status: 1, currentApproverRole: 1, createdAt: -1 });
LeaveRequestSchema.index({ institutionId: 1, proposedSubstituteEducatorId: 1, peerAcceptanceStatus: 1 });
LeaveRequestSchema.index({ institutionId: 1, 'attachments.attachmentId': 1 });
LeaveRequestSchema.index(
  { institutionId: 1, submittedByUserId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const LeaveRequest: Model<ILeaveRequestDocument> = model<ILeaveRequestDocument>(
  'LeaveRequest',
  LeaveRequestSchema
);
