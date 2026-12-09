import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ILeaveAttachmentDocument extends Document {
  institutionId: Types.ObjectId;
  attachmentId: string;
  uploadedByUserId: Types.ObjectId;
  educatorId?: Types.ObjectId;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  linkedLeaveRequestId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export const LeaveAttachmentSchema = new Schema<ILeaveAttachmentDocument>(
  {
    institutionId: { type: Schema.Types.ObjectId, ref: 'Institution', required: true },
    attachmentId: { type: String, required: true, unique: true },
    uploadedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    educatorId: { type: Schema.Types.ObjectId, ref: 'Educator' },
    fileName: { type: String, required: true, trim: true, maxlength: 180 },
    mimeType: { type: String, required: true, trim: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    storageKey: { type: String, required: true },
    linkedLeaveRequestId: { type: Schema.Types.ObjectId, ref: 'LeaveRequest' },
  },
  { timestamps: true }
);

LeaveAttachmentSchema.plugin(tenantScopingPlugin);
LeaveAttachmentSchema.index({ institutionId: 1, uploadedByUserId: 1, createdAt: -1 });
LeaveAttachmentSchema.index({ institutionId: 1, linkedLeaveRequestId: 1 });

export const LeaveAttachment: Model<ILeaveAttachmentDocument> = model<ILeaveAttachmentDocument>(
  'LeaveAttachment',
  LeaveAttachmentSchema
);
