import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IDepartmentDocument extends Document {
  institutionId: Types.ObjectId;
  name: string;
  code: string;
  hodName?: string;
  createdAt: Date;
  updatedAt: Date;
}

export const DepartmentSchema = new Schema<IDepartmentDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    hodName: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

DepartmentSchema.plugin(tenantScopingPlugin);
DepartmentSchema.index({ institutionId: 1, code: 1 }, { unique: true });
DepartmentSchema.index({ institutionId: 1, name: 1 });

export const Department: Model<IDepartmentDocument> = model<IDepartmentDocument>(
  'Department',
  DepartmentSchema
);
