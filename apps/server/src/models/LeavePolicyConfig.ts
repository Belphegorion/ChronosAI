import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import type {
  LeaveAccrualMode,
  LeaveApproverRole,
  LeaveCategory,
  SandwichMode,
} from '@chronosai/shared-types';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ILeavePolicyConfigDocument extends Document {
  institutionId: Types.ObjectId;
  code: string;
  name: string;
  description?: string;
  category: LeaveCategory;
  isActive: boolean;
  isPaid: boolean;
  annualQuotaDays: number;
  isUncapped: boolean;
  accrualMode: LeaveAccrualMode;
  allowCarryForward: boolean;
  maxCarryForwardDays: number;
  maxAccumulationDays: number;
  allowHalfDay: boolean;
  allowPeriodWise: boolean;
  sandwichMode: SandwichMode;
  includeHalfWorkingDayAs: 'HALF' | 'FULL';
  minNoticeDays: number;
  allowRetroactive: boolean;
  maxRetroactiveDays: number;
  maxConsecutiveDays?: number;
  requiresDocument: boolean;
  requireDocumentAfterDays?: number;
  requiresMatchingRestrictedHoliday: boolean;
  multiTierThresholdDaysOverride?: number;
  approvalChain: LeaveApproverRole[];
  allowCombineWithCodes: string[];
  eligibleEmploymentTypes: string[];
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

export const LeavePolicyConfigSchema = new Schema<ILeavePolicyConfigDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    code: { type: String, required: true, uppercase: true, trim: true, maxlength: 24 },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300 },
    category: {
      type: String,
      enum: [
        'CASUAL',
        'MEDICAL',
        'EARNED',
        'DUTY',
        'SPECIAL_CASUAL',
        'RESTRICTED_HOLIDAY',
        'COMP_OFF',
        'PARENTAL',
        'UNPAID',
        'OTHER',
      ],
      default: 'CASUAL',
    },
    isActive: { type: Boolean, default: true },
    isPaid: { type: Boolean, default: true },
    annualQuotaDays: { type: Number, required: true, default: 8, min: 0, max: 365 },
    isUncapped: { type: Boolean, default: false },
    accrualMode: {
      type: String,
      enum: ['FIXED_ANNUAL', 'MONTHLY_PRO_RATA', 'ON_DEMAND_EARNED'],
      default: 'FIXED_ANNUAL',
    },
    allowCarryForward: { type: Boolean, default: false },
    maxCarryForwardDays: { type: Number, default: 0, min: 0, max: 365 },
    maxAccumulationDays: { type: Number, default: 300, min: 0, max: 365 },
    allowHalfDay: { type: Boolean, default: true },
    allowPeriodWise: { type: Boolean, default: false },
    sandwichMode: {
      type: String,
      enum: ['NONE', 'ENCLOSED_ONLY', 'ENCLOSED_AND_ADJACENT'],
      default: 'NONE',
    },
    includeHalfWorkingDayAs: {
      type: String,
      enum: ['HALF', 'FULL'],
      default: 'FULL',
    },
    minNoticeDays: { type: Number, default: 0, min: 0, max: 90 },
    allowRetroactive: { type: Boolean, default: false },
    maxRetroactiveDays: { type: Number, default: 3, min: 0, max: 60 },
    maxConsecutiveDays: { type: Number, min: 1, max: 365 },
    requiresDocument: { type: Boolean, default: false },
    requireDocumentAfterDays: { type: Number, min: 0, max: 60 },
    requiresMatchingRestrictedHoliday: { type: Boolean, default: false },
    multiTierThresholdDaysOverride: { type: Number, min: 0, max: 60 },
    approvalChain: {
      type: [{ type: String, enum: ['HOD', 'ADMIN'] }],
      default: ['HOD'],
    },
    allowCombineWithCodes: { type: [String], default: [] },
    eligibleEmploymentTypes: { type: [String], default: [] },
    sortOrder: { type: Number, default: 10 },
  },
  { timestamps: true }
);

LeavePolicyConfigSchema.plugin(tenantScopingPlugin);
LeavePolicyConfigSchema.index({ institutionId: 1, code: 1 }, { unique: true });
LeavePolicyConfigSchema.index({ institutionId: 1, isActive: 1, sortOrder: 1 });

export const LeavePolicyConfig: Model<ILeavePolicyConfigDocument> = model<ILeavePolicyConfigDocument>(
  'LeavePolicyConfig',
  LeavePolicyConfigSchema
);
