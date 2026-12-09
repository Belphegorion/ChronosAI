import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ILeaveBalanceDocument extends Document {
  institutionId: Types.ObjectId;
  academicYearId: Types.ObjectId;
  educatorId: Types.ObjectId;
  policyId: Types.ObjectId;
  leaveCode: string;
  openingDays: number;
  accruedDays: number;
  adjustmentDays: number;
  pendingDays: number;
  usedDays: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export const LeaveBalanceSchema = new Schema<ILeaveBalanceDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    educatorId: { type: Schema.Types.ObjectId, ref: 'Educator', required: true },
    policyId: { type: Schema.Types.ObjectId, ref: 'LeavePolicyConfig', required: true },
    leaveCode: { type: String, required: true, uppercase: true, trim: true },
    openingDays: { type: Number, required: true, default: 0, min: 0 },
    accruedDays: { type: Number, required: true, default: 0 },
    adjustmentDays: { type: Number, required: true, default: 0 },
    pendingDays: { type: Number, required: true, default: 0, min: 0 },
    usedDays: { type: Number, required: true, default: 0, min: 0 },
    version: { type: Number, required: true, default: 1, min: 1 },
  },
  { timestamps: true }
);

LeaveBalanceSchema.plugin(tenantScopingPlugin);
LeaveBalanceSchema.index(
  { institutionId: 1, academicYearId: 1, educatorId: 1, leaveCode: 1 },
  { unique: true }
);
LeaveBalanceSchema.index({ institutionId: 1, educatorId: 1 });

export const LeaveBalance: Model<ILeaveBalanceDocument> = model<ILeaveBalanceDocument>(
  'LeaveBalance',
  LeaveBalanceSchema
);
