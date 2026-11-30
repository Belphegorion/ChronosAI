import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IProgramDocument extends Document {
  institutionId: Types.ObjectId;
  departmentId: Types.ObjectId;
  name: string;
  code: string;
  durationYears: number;
  createdAt: Date;
  updatedAt: Date;
}

export const ProgramSchema = new Schema<IProgramDocument>(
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
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    durationYears: {
      type: Number,
      required: true,
      default: 4,
      min: 1,
      max: 10,
    },
  },
  {
    timestamps: true,
  }
);

ProgramSchema.plugin(tenantScopingPlugin);
ProgramSchema.index({ institutionId: 1, code: 1 }, { unique: true });
ProgramSchema.index({ institutionId: 1, departmentId: 1 });
ProgramSchema.index({ institutionId: 1, name: 1 });

export const Program: Model<IProgramDocument> = model<IProgramDocument>(
  'Program',
  ProgramSchema
);
