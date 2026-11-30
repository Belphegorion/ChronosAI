import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { CourseType } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ICourseDocument extends Document {
  institutionId: Types.ObjectId;
  departmentId: Types.ObjectId;
  code: string;
  name: string;
  type: CourseType;
  lectureHours: number;
  tutorialHours: number;
  practicalHours: number;
  requiredVenueTypeId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const CourseSchema = new Schema<ICourseDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ['THEORY', 'LAB', 'TUTORIAL', 'ELECTIVE'],
      default: 'THEORY',
    },
    lectureHours: {
      type: Number,
      required: true,
      default: 3,
      min: 0,
    },
    tutorialHours: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    practicalHours: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    requiredVenueTypeId: {
      type: Schema.Types.ObjectId,
      ref: 'VenueType',
    },
  },
  {
    timestamps: true,
  }
);

CourseSchema.plugin(tenantScopingPlugin);
CourseSchema.index({ institutionId: 1, code: 1 }, { unique: true });
CourseSchema.index({ institutionId: 1, departmentId: 1 });
CourseSchema.index({ institutionId: 1, requiredVenueTypeId: 1 });

export const Course: Model<ICourseDocument> = model<ICourseDocument>('Course', CourseSchema);
