import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { UserRole } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IUserDocument extends Document {
  institutionId: Types.ObjectId;
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  departmentId?: Types.ObjectId;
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
      index: true,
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
      enum: ['ADMIN', 'HOD', 'COORDINATOR', 'VIEWER'],
      default: 'COORDINATOR',
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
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

// Tenant-first compound indexes (email index is created by field definition unique: true)
UserSchema.index({ institutionId: 1, email: 1 }, { unique: true });
UserSchema.index({ institutionId: 1, role: 1 });

export const User: Model<IUserDocument> = model<IUserDocument>('User', UserSchema);
