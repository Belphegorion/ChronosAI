import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ICourseOfferingDocument extends Document {
  institutionId: Types.ObjectId;
  courseId: Types.ObjectId;
  cohortId: Types.ObjectId;
  educatorId: Types.ObjectId;
  studentGroupId?: Types.ObjectId;
  electiveBasketId?: Types.ObjectId;
  sessionsPerWeek: number;
  sessionDurationSlots: number;
  requiredVenueTypeId: Types.ObjectId;
  pinnedVenueId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const CourseOfferingSchema = new Schema<ICourseOfferingDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },
    cohortId: {
      type: Schema.Types.ObjectId,
      ref: 'Cohort',
      required: true,
    },
    educatorId: {
      type: Schema.Types.ObjectId,
      ref: 'Educator',
      required: true,
    },
    studentGroupId: {
      type: Schema.Types.ObjectId,
      ref: 'StudentGroup',
    },
    electiveBasketId: {
      type: Schema.Types.ObjectId,
      ref: 'ElectiveBasket',
    },
    sessionsPerWeek: {
      type: Number,
      required: true,
      min: 1,
      max: 40,
    },
    sessionDurationSlots: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
      max: 8,
    },
    requiredVenueTypeId: {
      type: Schema.Types.ObjectId,
      ref: 'VenueType',
      required: true,
    },
    pinnedVenueId: {
      type: Schema.Types.ObjectId,
      ref: 'Venue',
    },
  },
  {
    timestamps: true,
  }
);

CourseOfferingSchema.plugin(tenantScopingPlugin);
CourseOfferingSchema.index({ institutionId: 1, cohortId: 1, courseId: 1 });
CourseOfferingSchema.index({ institutionId: 1, courseId: 1 });
CourseOfferingSchema.index({ institutionId: 1, educatorId: 1 });
CourseOfferingSchema.index({ institutionId: 1, requiredVenueTypeId: 1 });
CourseOfferingSchema.index({ institutionId: 1, studentGroupId: 1 });
CourseOfferingSchema.index({ institutionId: 1, electiveBasketId: 1 });

export const CourseOffering: Model<ICourseOfferingDocument> = model<ICourseOfferingDocument>(
  'CourseOffering',
  CourseOfferingSchema
);
