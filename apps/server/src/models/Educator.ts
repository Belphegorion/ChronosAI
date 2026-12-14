import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IEducatorSlot {
  day: number;
  slot: number;
}

export interface IEducatorDocument extends Document {
  institutionId: Types.ObjectId;
  employeeCode: string;
  name: string;
  email?: string;
  departmentId: Types.ObjectId;
  userId?: Types.ObjectId;
  sourceImportSessionId?: Types.ObjectId;
  qualifiedCourseIds: Types.ObjectId[];
  employmentType: 'PERMANENT' | 'CONTRACT' | 'VISITING' | 'ADJUNCT';
  designation?: string;
  joiningDate?: Date;
  leaveEligible: boolean;
  icsFeedTokenHash?: string;
  icsFeedEnabled: boolean;
  maxHoursPerDay: number;
  maxHoursPerWeek: number;
  unavailableSlots: IEducatorSlot[];
  preferredSlots: IEducatorSlot[];
  createdAt: Date;
  updatedAt: Date;
}

const SlotSchema = new Schema<IEducatorSlot>(
  {
    day: { type: Number, required: true },
    slot: { type: Number, required: true },
  },
  { _id: false }
);

export const EducatorSchema = new Schema<IEducatorDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    employeeCode: {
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
    email: {
      type: String,
      required: false,
      lowercase: true,
      trim: true,
      set: (v: unknown) => {
        if (typeof v !== 'string') return undefined;
        const trimmed = v.trim().toLowerCase();
        return trimmed.length > 0 ? trimmed : undefined;
      },
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: 'Department',
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    sourceImportSessionId: {
      type: Schema.Types.ObjectId,
      ref: 'ImportSession',
    },
    qualifiedCourseIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Course' }],
      default: [],
    },
    employmentType: {
      type: String,
      enum: ['PERMANENT', 'CONTRACT', 'VISITING', 'ADJUNCT'],
      default: 'PERMANENT',
    },
    designation: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    joiningDate: {
      type: Date,
    },
    leaveEligible: {
      type: Boolean,
      default: true,
    },
    icsFeedTokenHash: {
      type: String,
    },
    icsFeedEnabled: {
      type: Boolean,
      default: false,
    },
    maxHoursPerDay: {
      type: Number,
      required: true,
      default: 4,
      min: 1,
      max: 16,
    },
    maxHoursPerWeek: {
      type: Number,
      required: true,
      default: 18,
      min: 1,
      max: 80,
    },
    unavailableSlots: {
      type: [SlotSchema],
      default: [],
    },
    preferredSlots: {
      type: [SlotSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

EducatorSchema.plugin(tenantScopingPlugin);
EducatorSchema.index({ institutionId: 1, employeeCode: 1 }, { unique: true });
EducatorSchema.index(
  { institutionId: 1, email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);
EducatorSchema.index(
  { institutionId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $exists: true } } }
);
EducatorSchema.index({ institutionId: 1, departmentId: 1 });
EducatorSchema.index({ institutionId: 1, name: 1 });
EducatorSchema.index(
  { icsFeedTokenHash: 1 },
  { unique: true, partialFilterExpression: { icsFeedTokenHash: { $type: 'string' } } }
);

export const Educator: Model<IEducatorDocument> = model<IEducatorDocument>(
  'Educator',
  EducatorSchema
);
