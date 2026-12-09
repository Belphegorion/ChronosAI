import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export type LeaveLedgerEntryType =
  | 'OPENING'
  | 'ACCRUAL'
  | 'RESERVE'
  | 'COMMIT'
  | 'RELEASE'
  | 'REFUND'
  | 'ADJUSTMENT'
  | 'HOLIDAY_RECALC_ADJUST'
  | 'BACKFILL';

export interface ILeaveLedgerEntryDocument extends Document {
  institutionId: Types.ObjectId;
  academicYearId: Types.ObjectId;
  balanceId: Types.ObjectId;
  educatorId: Types.ObjectId;
  leaveCode: string;
  entryType: LeaveLedgerEntryType;
  deltaOpening: number;
  deltaAccrued: number;
  deltaAdjustment: number;
  deltaPending: number;
  deltaUsed: number;
  deltaAvailable: number;
  leaveRequestId?: Types.ObjectId;
  actorUserId?: Types.ObjectId;
  reason: string;
  createdAt: Date;
}

export const LeaveLedgerEntrySchema = new Schema<ILeaveLedgerEntryDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    academicYearId: { type: Schema.Types.ObjectId, ref: 'AcademicYear', required: true },
    balanceId: { type: Schema.Types.ObjectId, ref: 'LeaveBalance', required: true },
    educatorId: { type: Schema.Types.ObjectId, ref: 'Educator', required: true },
    leaveCode: { type: String, required: true, uppercase: true, trim: true },
    entryType: {
      type: String,
      enum: [
        'OPENING',
        'ACCRUAL',
        'RESERVE',
        'COMMIT',
        'RELEASE',
        'REFUND',
        'ADJUSTMENT',
        'HOLIDAY_RECALC_ADJUST',
        'BACKFILL',
      ],
      required: true,
    },
    deltaOpening: { type: Number, required: true, default: 0 },
    deltaAccrued: { type: Number, required: true, default: 0 },
    deltaAdjustment: { type: Number, required: true, default: 0 },
    deltaPending: { type: Number, required: true, default: 0 },
    deltaUsed: { type: Number, required: true, default: 0 },
    deltaAvailable: { type: Number, required: true },
    leaveRequestId: { type: Schema.Types.ObjectId, ref: 'LeaveRequest' },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

LeaveLedgerEntrySchema.plugin(tenantScopingPlugin);
LeaveLedgerEntrySchema.index({ institutionId: 1, balanceId: 1, createdAt: 1 });
LeaveLedgerEntrySchema.index({
  institutionId: 1,
  educatorId: 1,
  academicYearId: 1,
  leaveCode: 1,
  createdAt: -1,
});
LeaveLedgerEntrySchema.index({ institutionId: 1, leaveRequestId: 1 });

// Enforce append-only immutability on LeaveLedgerEntry
LeaveLedgerEntrySchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('LeaveLedgerEntry is append-only and cannot be modified.');
  }
});

LeaveLedgerEntrySchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne'],
  function () {
    throw new Error('LeaveLedgerEntry is append-only and cannot be updated.');
  }
);

export const LeaveLedgerEntry: Model<ILeaveLedgerEntryDocument> =
  model<ILeaveLedgerEntryDocument>('LeaveLedgerEntry', LeaveLedgerEntrySchema);
