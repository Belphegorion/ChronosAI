import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IStudentGroupDocument extends Document {
  institutionId: Types.ObjectId;
  cohortId: Types.ObjectId;
  code: string;
  name: string;
  headcount: number;
  createdAt: Date;
  updatedAt: Date;
}

export const StudentGroupSchema = new Schema<IStudentGroupDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
      index: true,
    },
    cohortId: {
      type: Schema.Types.ObjectId,
      ref: 'Cohort',
      required: true,
      index: true,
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
    headcount: {
      type: Number,
      required: true,
      min: 1,
      max: 1000,
    },
  },
  {
    timestamps: true,
  }
);

StudentGroupSchema.plugin(tenantScopingPlugin);
StudentGroupSchema.index({ institutionId: 1, code: 1 }, { unique: true });
StudentGroupSchema.index({ institutionId: 1, cohortId: 1 });

export const StudentGroup: Model<IStudentGroupDocument> = model<IStudentGroupDocument>(
  'StudentGroup',
  StudentGroupSchema
);
