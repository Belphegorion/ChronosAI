import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IRefreshTokenDocument extends Document {
  userId: Types.ObjectId;
  institutionId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  revokedAt?: Date;
  replacedByTokenHash?: string;
  ipAddress?: string;
  userAgent?: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'web' | 'android' | 'ios';
  appVersion?: string;
  lastUsedAt?: Date;
  createdAt: Date;
}

export const RefreshTokenSchema = new Schema<IRefreshTokenDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
    },
    replacedByTokenHash: {
      type: String,
    },
    ipAddress: {
      type: String,
    },
    userAgent: {
      type: String,
    },
    deviceId: {
      type: String,
      trim: true,
      maxlength: 64,
    },
    deviceName: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    platform: {
      type: String,
      enum: ['web', 'android', 'ios'],
      default: 'web',
    },
    appVersion: {
      type: String,
      trim: true,
      maxlength: 32,
    },
    lastUsedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Register tenant scoping plugin
RefreshTokenSchema.plugin(tenantScopingPlugin);

// Indexes (tokenHash is indexed by field definition unique: true)
RefreshTokenSchema.index({ institutionId: 1, userId: 1 });
RefreshTokenSchema.index({ institutionId: 1, userId: 1, deviceId: 1 });
RefreshTokenSchema.index({ userId: 1, expiresAt: 1 });
RefreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB TTL automated cleanup

export const RefreshToken: Model<IRefreshTokenDocument> = model<IRefreshTokenDocument>(
  'RefreshToken',
  RefreshTokenSchema
);
