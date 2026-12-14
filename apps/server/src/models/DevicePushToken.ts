import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IDevicePushTokenDocument extends Document {
  institutionId: Types.ObjectId;
  userId: Types.ObjectId;
  educatorId?: Types.ObjectId;
  deviceId: string;
  deviceName: string;
  platform: 'android' | 'ios';
  provider: 'FCM' | 'EXPO' | 'APNS';
  pushToken: string;
  pushEnabled: boolean;
  appVersion?: string;
  lastSeenAt: Date;
  revokedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const DevicePushTokenSchema = new Schema<IDevicePushTokenDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    educatorId: { type: Schema.Types.ObjectId, ref: 'Educator' },
    deviceId: { type: String, required: true, trim: true, maxlength: 64 },
    deviceName: { type: String, required: true, trim: true, maxlength: 100, default: 'Mobile Device' },
    platform: { type: String, enum: ['android', 'ios'], required: true },
    provider: { type: String, enum: ['FCM', 'EXPO', 'APNS'], default: 'FCM' },
    pushToken: { type: String, required: true, trim: true, maxlength: 512 },
    pushEnabled: { type: Boolean, default: true },
    appVersion: { type: String, trim: true, maxlength: 32 },
    lastSeenAt: { type: Date, default: Date.now },
    revokedAt: { type: Date },
  },
  { timestamps: true }
);

DevicePushTokenSchema.plugin(tenantScopingPlugin);
DevicePushTokenSchema.index({ institutionId: 1, userId: 1, deviceId: 1 }, { unique: true });
DevicePushTokenSchema.index({ institutionId: 1, educatorId: 1, pushEnabled: 1 });
DevicePushTokenSchema.index({ pushToken: 1 });

export const DevicePushToken: Model<IDevicePushTokenDocument> = model<IDevicePushTokenDocument>(
  'DevicePushToken',
  DevicePushTokenSchema
);
