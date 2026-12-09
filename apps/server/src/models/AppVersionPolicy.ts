import { Schema, model, type Document, type Model, type Types } from 'mongoose';

export type AppClientPlatform = 'IOS' | 'ANDROID' | 'WEB';

export interface IAppVersionPolicyDocument extends Document {
  platform: AppClientPlatform;
  minSupportedVersion: string;
  recommendedVersion: string;
  updateUrl?: string;
  message?: string;
  updatedByUserId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SEMVER_RX = /^\d+\.\d+(?:\.\d+)?$/;

export const AppVersionPolicySchema = new Schema<IAppVersionPolicyDocument>(
  {
    platform: {
      type: String,
      enum: ['IOS', 'ANDROID', 'WEB'],
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    minSupportedVersion: {
      type: String,
      required: true,
      trim: true,
      match: SEMVER_RX,
    },
    recommendedVersion: {
      type: String,
      required: true,
      trim: true,
      match: SEMVER_RX,
    },
    updateUrl: {
      type: String,
      trim: true,
      maxlength: 512,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    updatedByUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

export const AppVersionPolicy: Model<IAppVersionPolicyDocument> = model<IAppVersionPolicyDocument>(
  'AppVersionPolicy',
  AppVersionPolicySchema
);
