import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { UserRole, UserStatus } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IUserDocument extends Document {
  institutionId: Types.ObjectId;
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  departmentId?: Types.ObjectId;
  educatorId?: Types.ObjectId;
  status: UserStatus;
  tokenVersion: number;
  mustChangePassword: boolean;
  invitedBy?: Types.ObjectId;
  invitedAt?: Date;
  passwordChangedAt?: Date;
  failedLoginAttempts: number;
  lockedUntil?: Date;
  emailVerified: boolean;
  emailVerificationToken?: string;
  emailVerificationExpires?: Date;
  passwordResetToken?: string;
  passwordResetExpires?: Date;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const UserSchema = new Schema<IUserDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      unique: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ['ADMIN', 'HOD', 'COORDINATOR', 'TEACHER', 'VIEWER'],
      default: 'COORDINATOR',
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
    },
    educatorId: {
      type: Schema.Types.ObjectId,
      ref: 'Educator',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INVITED', 'SUSPENDED', 'DISABLED'],
      default: 'ACTIVE',
    },
    tokenVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    invitedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    invitedAt: {
      type: Date,
    },
    passwordChangedAt: {
      type: Date,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    lockedUntil: {
      type: Date,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationToken: {
      type: String,
    },
    emailVerificationExpires: {
      type: Date,
    },
    passwordResetToken: {
      type: String,
    },
    passwordResetExpires: {
      type: Date,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Register tenant scoping plugin
UserSchema.plugin(tenantScopingPlugin);

// Tenant-first compound indexes (email uniqueness is enforced globally)
UserSchema.index({ institutionId: 1, role: 1 });
UserSchema.index({ institutionId: 1, status: 1, role: 1 });
UserSchema.index({ institutionId: 1, createdAt: -1 });
UserSchema.index(
  { institutionId: 1, educatorId: 1 },
  { unique: true, partialFilterExpression: { educatorId: { $exists: true } } }
);
UserSchema.index(
  { emailVerificationToken: 1 },
  { partialFilterExpression: { emailVerificationToken: { $type: 'string' } } }
);
UserSchema.index(
  { passwordResetToken: 1 },
  { partialFilterExpression: { passwordResetToken: { $type: 'string' } } }
);

export const User: Model<IUserDocument> = model<IUserDocument>('User', UserSchema);
