import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type { RuleType } from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IDynamicHODRuleDocument extends Document {
  institutionId: Types.ObjectId;
  departmentId: Types.ObjectId;
  name: string;
  ruleType: RuleType;
  courseOfferingId?: Types.ObjectId;
  educatorId?: Types.ObjectId;
  targetDay?: number;
  targetSlot?: number;
  targetDuration?: number;
  quotaCount?: number;
  isHard: boolean;
  weight: number;
  active: boolean;
  archivedAt?: Date;
  deletedAt?: Date;
  promptAuditId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const DynamicHODRuleSchema = new Schema<IDynamicHODRuleDocument>(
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
    name: {
      type: String,
      required: true,
      trim: true,
    },
    ruleType: {
      type: String,
      enum: [
        'CONTIGUOUS_BLOCK',
        'TEMPORAL_BLACKOUT',
        'WEEKLY_QUOTA',
        'DAILY_DISPERSION',
        'PREFERRED_TIMESLOT',
      ],
      required: true,
    },
    courseOfferingId: {
      type: Schema.Types.ObjectId,
      ref: 'CourseOffering',
    },
    educatorId: {
      type: Schema.Types.ObjectId,
      ref: 'Educator',
    },
    targetDay: {
      type: Number,
      min: 1,
      max: 7,
    },
    targetSlot: {
      type: Number,
      min: 0,
      max: 15,
    },
    targetDuration: {
      type: Number,
      min: 1,
      max: 8,
    },
    quotaCount: {
      type: Number,
      min: 1,
      max: 40,
    },
    isHard: {
      type: Boolean,
      default: true,
    },
    weight: {
      type: Number,
      default: 100,
      min: 1,
      max: 100,
    },
    active: {
      type: Boolean,
      default: true,
    },
    archivedAt: {
      type: Date,
    },
    deletedAt: {
      type: Date,
    },
    promptAuditId: {
      type: Schema.Types.ObjectId,
      ref: 'AIConstraintAudit',
    },
  },
  {
    timestamps: true,
  }
);

DynamicHODRuleSchema.plugin(tenantScopingPlugin);
DynamicHODRuleSchema.index({ institutionId: 1, departmentId: 1, active: 1 });
DynamicHODRuleSchema.index({ institutionId: 1, active: 1 });
DynamicHODRuleSchema.index({ institutionId: 1, educatorId: 1 });
DynamicHODRuleSchema.index({ institutionId: 1, courseOfferingId: 1 });

export const DynamicHODRule: Model<IDynamicHODRuleDocument> = model<IDynamicHODRuleDocument>(
  'DynamicHODRule',
  DynamicHODRuleSchema
);
