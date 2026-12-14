import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { NotificationType } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface INotificationDocument extends Document {
  institutionId: Types.ObjectId;
  recipientUserId: Types.ObjectId;
  educatorId?: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  pushTitle?: string;
  pushBody?: string;
  deepLink?: string;
  metadata?: Record<string, any>;
  isRead: boolean;
  readAt?: Date;
  pushDeliveredAt?: Date;
  pushError?: string;
  createdAt: Date;
  updatedAt: Date;
}

export const NotificationSchema = new Schema<INotificationDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    recipientUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    educatorId: { type: Schema.Types.ObjectId, ref: 'Educator' },
    type: {
      type: String,
      enum: [
        'LEAVE_SUBMITTED',
        'LEAVE_APPROVED',
        'LEAVE_REJECTED',
        'LEAVE_CANCELLED',
        'LEAVE_RECALCULATED',
        'PEER_SUB_REQUEST',
        'PEER_SUB_RESPONSE',
        'SUBSTITUTION_ASSIGNED',
        'SUBSTITUTION_CANCELLED',
        'SCHEDULE_DISRUPTION',
        'ACCOUNT_DELETION_REQUESTED',
      ],
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    body: { type: String, required: true, trim: true, maxlength: 400 },
    pushTitle: { type: String, trim: true, maxlength: 140 },
    pushBody: { type: String, trim: true, maxlength: 240 },
    deepLink: { type: String, trim: true, maxlength: 200 },
    metadata: { type: Schema.Types.Mixed },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
    pushDeliveredAt: { type: Date },
    pushError: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

NotificationSchema.plugin(tenantScopingPlugin);
NotificationSchema.index({ institutionId: 1, recipientUserId: 1, isRead: 1, createdAt: -1 });
NotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });

export const Notification: Model<INotificationDocument> = model<INotificationDocument>(
  'Notification',
  NotificationSchema
);
