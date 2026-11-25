import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';

export interface IVenueUnavailableSlot {
  day: number;
  slot: number;
}

export interface IVenueDocument extends Document {
  institutionId: Types.ObjectId;
  code: string;
  name: string;
  building: string;
  floor: number;
  capacity: number;
  venueTypeId: Types.ObjectId;
  equipmentTags: string[];
  isSpare: boolean;
  unavailableSlots: IVenueUnavailableSlot[];
  createdAt: Date;
  updatedAt: Date;
}

const UnavailableSlotSchema = new Schema<IVenueUnavailableSlot>(
  {
    day: { type: Number, required: true },
    slot: { type: Number, required: true },
  },
  { _id: false }
);

export const VenueSchema = new Schema<IVenueDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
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
    building: {
      type: String,
      required: true,
      trim: true,
    },
    floor: {
      type: Number,
      required: true,
      default: 1,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
    },
    venueTypeId: {
      type: Schema.Types.ObjectId,
      ref: 'VenueType',
      required: true,
      index: true,
    },
    equipmentTags: {
      type: [String],
      default: [],
    },
    isSpare: {
      type: Boolean,
      default: false,
      index: true,
    },
    unavailableSlots: {
      type: [UnavailableSlotSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

VenueSchema.plugin(tenantScopingPlugin);
VenueSchema.index({ institutionId: 1, code: 1 }, { unique: true });
VenueSchema.index({ institutionId: 1, venueTypeId: 1, capacity: 1 });

export const Venue: Model<IVenueDocument> = model<IVenueDocument>('Venue', VenueSchema);
