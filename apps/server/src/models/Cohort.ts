import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface ICohortDocument extends Document {
  institutionId: Types.ObjectId;
  programId: Types.ObjectId;
  departmentId: Types.ObjectId;
  code: string;
  name: string;
  academicYear: number;
  semester: number;
  section: string;
  headcount: number;
  baseVenueId?: Types.ObjectId;
  advisorName?: string;
  createdAt: Date;
  updatedAt: Date;
}

export const CohortSchema = new Schema<ICohortDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
      index: true,
    },
    programId: {
      type: Schema.Types.ObjectId,
      ref: 'Program',
      required: true,
      index: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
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
    academicYear: {
      type: Number,
      required: true,
      min: 1,
      max: 10,
    },
    semester: {
      type: Number,
      required: true,
      min: 1,
      max: 20,
    },
    section: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    headcount: {
      type: Number,
      required: true,
      min: 1,
      max: 1000,
    },
    baseVenueId: {
      type: Schema.Types.ObjectId,
      ref: 'Venue',
    },
    advisorName: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

CohortSchema.plugin(tenantScopingPlugin);
CohortSchema.index({ institutionId: 1, code: 1 }, { unique: true });
CohortSchema.index({ institutionId: 1, departmentId: 1 });

export const Cohort: Model<ICohortDocument> = model<ICohortDocument>(
  'Cohort',
  CohortSchema
);
