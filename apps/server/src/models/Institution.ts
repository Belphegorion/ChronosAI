import { Schema, model, type Document, type Model } from 'mongoose';
import type { TimeConfig, Terminology, Signatory, OnboardingStatus, AcademicTerm } from '@chronosai/shared-types';

export interface IInstitutionDocument extends Document {
  name: string;
  code: string;
  slug: string;
  logoUrl?: string;
  address?: string;
  timezone: string;
  academicYear: string;
  term: AcademicTerm;
  timeConfig: TimeConfig;
  terminology: Terminology;
  signatories: Signatory[];
  onboarding: {
    status: OnboardingStatus;
    completedAt?: Date;
    draftData?: Record<string, any>;
  };
  isDemo?: boolean;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const TimeBreakSchema = new Schema(
  {
    afterSlot: { type: Number, required: true },
    minutes: { type: Number, required: true },
    label: { type: String, required: true },
  },
  { _id: false }
);

const TimeConfigSchema = new Schema(
  {
    days: { type: [Number], default: [1, 2, 3, 4, 5] },
    dayStart: { type: String, default: '09:00' },
    slotMinutes: { type: Number, default: 60 },
    slotsPerDay: { type: Number, default: 7 },
    breaks: {
      type: [TimeBreakSchema],
      default: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
    },
  },
  { _id: false }
);

const TerminologySchema = new Schema(
  {
    educator: { type: String, default: 'Faculty' },
    cohort: { type: String, default: 'Section' },
    venue: { type: String, default: 'Classroom' },
  },
  { _id: false }
);

const SignatorySchema = new Schema(
  {
    role: { type: String, required: true },
    name: { type: String, required: true },
    title: { type: String, required: true },
  },
  { _id: false }
);

export const InstitutionSchema = new Schema<IInstitutionDocument>(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true, unique: true },
    slug: { type: String, required: true, lowercase: true, trim: true, unique: true },
    logoUrl: { type: String },
    address: { type: String },
    timezone: { type: String, default: 'Asia/Kolkata' },
    academicYear: { type: String, default: '2026-2027' },
    term: {
      type: String,
      enum: ['ODD', 'EVEN', 'ANNUAL', 'SUMMER'],
      default: 'ODD',
    },
    timeConfig: { type: TimeConfigSchema, required: true, default: () => ({}) },
    terminology: { type: TerminologySchema, default: () => ({}) },
    signatories: { type: [SignatorySchema], default: [] },
    onboarding: {
      status: {
        type: String,
        enum: [
          'step_1',
          'step_2',
          'step_3',
          'step_4',
          'step_5',
          'step_6',
          'step_7',
          'step_8',
          'complete',
        ],
        default: 'step_1',
      },
      completedAt: { type: Date },
      draftData: { type: Schema.Types.Mixed, default: {} },
    },
    isDemo: { type: Boolean, default: false },
    expiresAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

InstitutionSchema.index({ 'onboarding.status': 1 });
InstitutionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Institution: Model<IInstitutionDocument> = model<IInstitutionDocument>(
  'Institution',
  InstitutionSchema
);
