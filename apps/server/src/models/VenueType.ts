import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IVenueTypeDocument extends Document {
  institutionId: Types.ObjectId;
  code: string;
  name: string;
  isSpecialized: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const VenueTypeSchema = new Schema<IVenueTypeDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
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
    isSpecialized: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

VenueTypeSchema.plugin(tenantScopingPlugin);
VenueTypeSchema.index({ institutionId: 1, code: 1 }, { unique: true });
VenueTypeSchema.index({ institutionId: 1, name: 1 });

export const VenueType: Model<IVenueTypeDocument> = model<IVenueTypeDocument>(
  'VenueType',
  VenueTypeSchema
);
