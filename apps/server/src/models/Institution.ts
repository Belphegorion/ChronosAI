import { Schema, model, type Document, type Model } from 'mongoose';
import {
  DEFAULT_TIME_CONFIG,
  cloneDefaultTimeConfig,
  cloneDefaultWorkingWeekConfig,
  cloneDefaultInstitutionLeaveSettings,
  type TimeConfig,
  type WorkingWeekConfig,
  type InstitutionLeaveSettings,
  type Terminology,
  type Signatory,
  type OnboardingStatus,
  type AcademicTerm,
} from '@chronosai/shared-types';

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
  workingWeekConfig?: WorkingWeekConfig;
  leaveSettings?: InstitutionLeaveSettings;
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
    afterSlot: {
      type: Number,
      required: true,
      min: 0,
      max: 15,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'afterSlot must be an integer',
      },
    },
    minutes: {
      type: Number,
      required: true,
      min: 5,
      max: 180,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'minutes must be an integer',
      },
    },
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
  },
  { _id: false }
);

const TimeConfigSchema = new Schema(
  {
    days: {
      type: [Number],
      required: true,
      default: () => [...DEFAULT_TIME_CONFIG.days],
      validate: {
        validator: (arr: number[]) =>
          Array.isArray(arr) &&
          arr.length >= 1 &&
          arr.length <= 7 &&
          new Set(arr).size === arr.length &&
          arr.every((d) => Number.isInteger(d) && d >= 1 && d <= 7),
        message: 'days must contain 1 to 7 unique integer day numbers (1..7)',
      },
    },
    dayStart: {
      type: String,
      required: true,
      default: DEFAULT_TIME_CONFIG.dayStart,
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, 'dayStart must be in HH:mm 24-hour format'],
    },
    slotMinutes: {
      type: Number,
      required: true,
      min: 15,
      max: 180,
      default: DEFAULT_TIME_CONFIG.slotMinutes,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'slotMinutes must be an integer',
      },
    },
    slotsPerDay: {
      type: Number,
      required: true,
      min: 1,
      max: 16,
      default: DEFAULT_TIME_CONFIG.slotsPerDay,
      validate: {
        validator: (value: number) => Number.isInteger(value),
        message: 'slotsPerDay must be an integer',
      },
    },
    breaks: {
      type: [TimeBreakSchema],
      default: () => cloneDefaultTimeConfig().breaks,
      validate: {
        validator: function (breaks: Array<{ afterSlot: number }>) {
          if (!Array.isArray(breaks)) return false;
          const seen = new Set<number>();
          const slotsPerDay =
            typeof (this as any)?.slotsPerDay === 'number' ? (this as any).slotsPerDay : 16;
          for (const b of breaks) {
            if (b.afterSlot >= slotsPerDay || seen.has(b.afterSlot)) {
              return false;
            }
            seen.add(b.afterSlot);
          }
          return true;
        },
        message: 'breaks must have unique afterSlot indices strictly less than slotsPerDay',
      },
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
    workingWeekConfig: {
      type: Schema.Types.Mixed,
      default: () => cloneDefaultWorkingWeekConfig([...DEFAULT_TIME_CONFIG.days]),
    },
    leaveSettings: {
      type: Schema.Types.Mixed,
      default: () => cloneDefaultInstitutionLeaveSettings(),
    },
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
InstitutionSchema.index({ isDemo: 1, expiresAt: 1 });
InstitutionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Institution: Model<IInstitutionDocument> = model<IInstitutionDocument>(
  'Institution',
  InstitutionSchema
);
