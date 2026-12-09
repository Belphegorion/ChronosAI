import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ILeaveDayOccupancyDocument extends Document {
  institutionId: Types.ObjectId;
  educatorId: Types.ObjectId;
  leaveRequestId: Types.ObjectId;
  dateKey: string;
  slotKey: string;
  createdAt: Date;
  updatedAt: Date;
}

export const LeaveDayOccupancySchema = new Schema<ILeaveDayOccupancyDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    educatorId: { type: Schema.Types.ObjectId, ref: 'Educator', required: true },
    leaveRequestId: { type: Schema.Types.ObjectId, ref: 'LeaveRequest', required: true },
    dateKey: { type: String, required: true, trim: true },
    slotKey: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

LeaveDayOccupancySchema.plugin(tenantScopingPlugin);
LeaveDayOccupancySchema.index(
  { institutionId: 1, educatorId: 1, dateKey: 1, slotKey: 1 },
  { unique: true }
);
LeaveDayOccupancySchema.index({ institutionId: 1, leaveRequestId: 1 });

export const LeaveDayOccupancy: Model<ILeaveDayOccupancyDocument> =
  model<ILeaveDayOccupancyDocument>('LeaveDayOccupancy', LeaveDayOccupancySchema);
