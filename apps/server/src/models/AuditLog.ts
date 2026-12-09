import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { AuditAction } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IAuditLogDocument extends Document {
  institutionId: Types.ObjectId;
  userId: Types.ObjectId;
  action: AuditAction;
  resourceType: string;
  resourceId?: string;
  diff?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
  timestamp: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const AuditLogSchema = new Schema<IAuditLogDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      enum: [
        'SOLVE_TRIGGERED',
        'TIMETABLE_PUBLISHED',
        'RULE_CREATED',
        'SESSION_OVERRIDE',
        'CSV_IMPORT',
        'USER_LOGIN',
        'USER_INVITED',
        'ACADEMIC_YEAR_SAVED',
        'CALENDAR_EVENT_CHANGED',
        'CALENDAR_IMPORTED',
        'EXAM_TIMETABLE_SAVED',
        'IMPORT_STARTED',
        'IMPORT_COMMITTED',
        'IMPORT_ROLLED_BACK',
        'TEACHER_ACCOUNT_CREATED',
        'TEACHER_PASSWORD_RESET',
        'USER_ROLE_CHANGED',
        'LEAVE_POLICY_SAVED',
        'LEAVE_BALANCE_ADJUSTED',
        'LEAVE_REQUEST_SUBMITTED',
        'LEAVE_REQUEST_APPROVED',
        'LEAVE_REQUEST_REJECTED',
        'LEAVE_REQUEST_CANCELLED',
        'LEAVE_PEER_RESPONDED',
        'SUBSTITUTION_ASSIGNED',
        'SUBSTITUTION_CANCELLED',
        'ICS_FEED_ROTATED',
        'DEVICE_REVOKED',
        'ACCOUNT_DELETION_REQUESTED',
      ],
      required: true,
    },
    resourceType: {
      type: String,
      required: true,
      trim: true,
    },
    resourceId: {
      type: String,
      trim: true,
    },
    diff: {
      type: Schema.Types.Mixed,
    },
    ipAddress: {
      type: String,
      trim: true,
    },
    userAgent: {
      type: String,
      trim: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

AuditLogSchema.plugin(tenantScopingPlugin);
AuditLogSchema.index({ institutionId: 1, action: 1, timestamp: -1 });
AuditLogSchema.index({ institutionId: 1, timestamp: -1 });
AuditLogSchema.index({ institutionId: 1, userId: 1, timestamp: -1 });

export const AuditLog: Model<IAuditLogDocument> = model<IAuditLogDocument>(
  'AuditLog',
  AuditLogSchema
);
