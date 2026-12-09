import { Schema, model, type Document, type Model, type Types } from 'mongoose';
import { tenantScopingPlugin } from '../plugins/tenantScopingPlugin.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import type { ITimetableDocument } from './Timetable.js';

export interface ITimetableSlotDocument extends Document {
  institutionId: Types.ObjectId;
  timetableId: Types.ObjectId;
  sessionId: Types.ObjectId;
  courseOfferingId?: Types.ObjectId;
  courseId: Types.ObjectId;
  cohortId: Types.ObjectId;
  educatorId: Types.ObjectId;
  venueId: Types.ObjectId;
  studentGroupId?: Types.ObjectId;
  day: number;
  period: number;
  sessionStartSlot: number;
  sessionDuration: number;
  sessionType: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
  hasStudentGroup: boolean;
  isElective: boolean;
  isOverridden: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const TimetableSlotSchema = new Schema<ITimetableSlotDocument>(
  {
    institutionId: {
      type: Schema.Types.ObjectId,
      ref: 'Institution',
      required: true,
    },
    timetableId: {
      type: Schema.Types.ObjectId,
      ref: 'Timetable',
      required: true,
    },
    sessionId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    courseOfferingId: {
      type: Schema.Types.ObjectId,
      ref: 'CourseOffering',
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },
    cohortId: {
      type: Schema.Types.ObjectId,
      ref: 'Cohort',
      required: true,
    },
    educatorId: {
      type: Schema.Types.ObjectId,
      ref: 'Educator',
      required: true,
    },
    venueId: {
      type: Schema.Types.ObjectId,
      ref: 'Venue',
      required: true,
    },
    studentGroupId: {
      type: Schema.Types.ObjectId,
      ref: 'StudentGroup',
    },
    day: {
      type: Number,
      required: true,
      min: 1,
      max: 7,
    },
    period: {
      type: Number,
      required: true,
      min: 0,
      max: 15,
    },
    sessionStartSlot: {
      type: Number,
      required: true,
      min: 0,
      max: 15,
    },
    sessionDuration: {
      type: Number,
      required: true,
      min: 1,
      max: 8,
    },
    sessionType: {
      type: String,
      enum: ['LECTURE', 'TUTORIAL', 'PRACTICAL'],
      default: 'LECTURE',
      required: true,
    },
    hasStudentGroup: {
      type: Boolean,
      default: false,
      required: true,
    },
    isElective: {
      type: Boolean,
      default: false,
      required: true,
    },
    isOverridden: {
      type: Boolean,
      default: false,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

TimetableSlotSchema.plugin(tenantScopingPlugin);

// Lookup & schedule rendering compound indexes
TimetableSlotSchema.index({ institutionId: 1, timetableId: 1, day: 1, period: 1 });
TimetableSlotSchema.index({ institutionId: 1, timetableId: 1, cohortId: 1, day: 1, period: 1 });
TimetableSlotSchema.index(
  { institutionId: 1, timetableId: 1, educatorId: 1 },
  { name: 'idx_slot_inst_tt_educator' }
);

// Hard database-level conflict prevention on non-overridden slots
TimetableSlotSchema.index(
  { institutionId: 1, timetableId: 1, educatorId: 1, day: 1, period: 1 },
  {
    unique: true,
    partialFilterExpression: { isOverridden: false },
  }
);
TimetableSlotSchema.index(
  { institutionId: 1, timetableId: 1, venueId: 1, day: 1, period: 1 },
  {
    unique: true,
    partialFilterExpression: { isOverridden: false },
  }
);
TimetableSlotSchema.index(
  { institutionId: 1, timetableId: 1, cohortId: 1, day: 1, period: 1 },
  {
    unique: true,
    name: 'uniq_slot_cohort_core',
    partialFilterExpression: {
      isOverridden: false,
      hasStudentGroup: false,
      isElective: false,
    },
  }
);

export const TimetableSlot: Model<ITimetableSlotDocument> = model<ITimetableSlotDocument>(
  'TimetableSlot',
  TimetableSlotSchema
);

/**
 * Synchronizes normalized TimetableSlot occupancy documents in bulk from a Timetable.
 * Uses deleteMany + ordered bulk insertMany so partial unique indexes enforce zero
 * non-overridden educator, venue, and whole-cohort double-bookings at the DB layer.
 */
export async function syncTimetableSlots(
  timetable: Pick<ITimetableDocument, '_id' | 'institutionId' | 'sessions'>,
  electiveOfferingIds?: Set<string>
): Promise<number> {
  const timetableId = timetable._id;
  const institutionId = timetable.institutionId;

  return TenantContext.run(institutionId.toString(), async () => {
    await TimetableSlot.deleteMany({ institutionId, timetableId });

    const sessions = Array.isArray(timetable.sessions) ? timetable.sessions : [];
    if (sessions.length === 0) return 0;

    const docs: Array<Record<string, any>> = [];
    for (const s of sessions) {
      const day = Number(s.day ?? s.dayOfWeek ?? 1);
      const startSlot = Number(s.slot ?? s.startSlotIndex ?? 0);
      const duration = Math.max(1, Number(s.duration ?? s.durationSlots ?? 1));
      const offeringIdStr = s.courseOfferingId ? s.courseOfferingId.toString() : undefined;
      const isElective = Boolean(offeringIdStr && electiveOfferingIds?.has(offeringIdStr));
      const hasStudentGroup = Boolean(s.studentGroupId);
      const isOverridden = Boolean(s.isOverridden);

      for (let offset = 0; offset < duration; offset++) {
        const period = startSlot + offset;
        if (period < 0 || period > 15) continue;
        docs.push({
          institutionId,
          timetableId,
          sessionId: s._id || timetableId,
          courseOfferingId: s.courseOfferingId,
          courseId: s.courseId,
          cohortId: s.cohortId,
          educatorId: s.educatorId,
          venueId: s.venueId,
          studentGroupId: s.studentGroupId,
          day,
          period,
          sessionStartSlot: startSlot,
          sessionDuration: duration,
          sessionType: s.sessionType || 'LECTURE',
          hasStudentGroup,
          isElective,
          isOverridden,
        });
      }
    }

    if (docs.length === 0) return 0;
    await TimetableSlot.insertMany(docs, { ordered: true });
    return docs.length;
  });
}
