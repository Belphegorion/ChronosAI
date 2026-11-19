import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IElectiveBasketDocument extends Document {
  institutionId: Types.ObjectId;
  departmentId: Types.ObjectId;
  code: string;
  name: string;
  courseIds: Types.ObjectId[];
  cohortIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

export const ElectiveBasketSchema = new Schema<IElectiveBasketDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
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
    courseIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
      default: [],
    },
    cohortIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Cohort' }],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

ElectiveBasketSchema.plugin(tenantScopingPlugin);
ElectiveBasketSchema.index({ institutionId: 1, code: 1 }, { unique: true });
ElectiveBasketSchema.index({ institutionId: 1, departmentId: 1 });

export const ElectiveBasket: Model<IElectiveBasketDocument> = model<IElectiveBasketDocument>(
  'ElectiveBasket',
  ElectiveBasketSchema
);
