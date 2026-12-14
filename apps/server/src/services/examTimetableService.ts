import type {
  AutoArrangeExamTimetableInput,
  ExamSessionEntry,
  CalendarEventScope,
} from '@chronosai/shared-types';
import {
  AcademicYear,
  CalendarEvent,
  Cohort,
  Course,
  CourseOffering,
  Educator,
  ExamTimetable,
  Venue,
  type IExamTimetableDocument,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { invalidateTenantCalendarCache } from './calendarCacheService.js';
import { resolveDateRange, isValidObjectId } from './calendarProjectionService.js';

export interface ExamValidationIssue {
  severity: 'ERROR' | 'WARNING';
  code:
    | 'OUTSIDE_WINDOW'
    | 'INVALID_TIME_RANGE'
    | 'COHORT_CLASH'
    | 'VENUE_CLASH'
    | 'INVIGILATOR_CLASH'
    | 'VENUE_CAPACITY_SHORTFALL'
    | 'HOLIDAY_CONFLICT';
  message: string;
  entryIndices: number[];
  dateKey?: string;
}

export interface ExamValidationReport {
  valid: boolean;
  errorCount: number;
  warningCount: number;
  issues: ExamValidationIssue[];
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
}

export async function validateExamEntries(
  institutionId: string,
  params: {
    academicYearId: string;
    startDateKey: string;
    endDateKey: string;
    entries: ExamSessionEntry[];
    redisUrl?: string;
  }
): Promise<ExamValidationReport> {
  return TenantContext.run(institutionId, async () => {
    const issues: ExamValidationIssue[] = [];
    const { entries, startDateKey, endDateKey } = params;

    const [cohorts, venues, educators, projection] = await Promise.all([
      Cohort.find({ institutionId }).select('code name headcount').lean(),
      Venue.find({ institutionId }).select('code name capacity').lean(),
      Educator.find({ institutionId }).select('employeeCode name').lean(),
      resolveDateRange(institutionId, {
        from: startDateKey,
        to: endDateKey,
        academicYearId: params.academicYearId,
        includeSessions: false,
        redisUrl: params.redisUrl,
      }),
    ]);

    const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));
    const venueMap = new Map(venues.map((v) => [v._id.toString(), v]));
    const educatorMap = new Map(educators.map((e) => [e._id.toString(), e]));
    const dayMap = new Map(projection.days.map((d) => [d.dateKey, d]));

    // Entry-level checks
    entries.forEach((entry, idx) => {
      if (entry.dateKey < startDateKey || entry.dateKey > endDateKey) {
        issues.push({
          severity: 'ERROR',
          code: 'OUTSIDE_WINDOW',
          message: `${entry.courseCode} exam on ${entry.dateKey} falls outside exam window (${startDateKey}..${endDateKey})`,
          entryIndices: [idx],
          dateKey: entry.dateKey,
        });
      }

      if (toMinutes(entry.startTime) >= toMinutes(entry.endTime)) {
        issues.push({
          severity: 'ERROR',
          code: 'INVALID_TIME_RANGE',
          message: `${entry.courseCode} exam start (${entry.startTime}) must be earlier than end (${entry.endTime})`,
          entryIndices: [idx],
          dateKey: entry.dateKey,
        });
      }

      if (entry.venueIds.length > 0 && entry.cohortIds.length > 0) {
        const totalStudents = entry.cohortIds.reduce(
          (sum, id) => sum + (cohortMap.get(id)?.headcount || 0),
          0
        );
        const totalSeats = entry.venueIds.reduce(
          (sum, id) => sum + (venueMap.get(id)?.capacity || 0),
          0
        );
        if (totalSeats > 0 && totalStudents > totalSeats) {
          issues.push({
            severity: 'WARNING',
            code: 'VENUE_CAPACITY_SHORTFALL',
            message: `${entry.courseCode} on ${entry.dateKey} assigns ${totalStudents} students to ${totalSeats} hall seats`,
            entryIndices: [idx],
            dateKey: entry.dateKey,
          });
        }
      }

      const dayInfo = dayMap.get(entry.dateKey);
      if (
        dayInfo &&
        (dayInfo.classification === 'HOLIDAY' ||
          dayInfo.classification === 'VACATION' ||
          dayInfo.isoWeekday === 7)
      ) {
        issues.push({
          severity: 'WARNING',
          code: 'HOLIDAY_CONFLICT',
          message: `${entry.courseCode} exam on ${entry.dateKey} falls on a non-working/holiday date (${dayInfo.classification})`,
          entryIndices: [idx],
          dateKey: entry.dateKey,
        });
      }
    });

    // Pairwise overlap checks on same dateKey
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const a = entries[i];
        const b = entries[j];
        if (a.dateKey !== b.dateKey) continue;
        if (!timesOverlap(a.startTime, a.endTime, b.startTime, b.endTime)) continue;

        for (const cId of a.cohortIds) {
          if (b.cohortIds.includes(cId)) {
            const cohortCode = cohortMap.get(cId)?.code || cId;
            issues.push({
              severity: 'ERROR',
              code: 'COHORT_CLASH',
              message: `Cohort ${cohortCode} is double-booked on ${a.dateKey} (${a.courseCode} vs ${b.courseCode})`,
              entryIndices: [i, j],
              dateKey: a.dateKey,
            });
          }
        }

        for (const vId of a.venueIds) {
          if (b.venueIds.includes(vId)) {
            const venueCode = venueMap.get(vId)?.code || vId;
            issues.push({
              severity: 'ERROR',
              code: 'VENUE_CLASH',
              message: `Venue ${venueCode} is double-booked on ${a.dateKey} (${a.courseCode} vs ${b.courseCode})`,
              entryIndices: [i, j],
              dateKey: a.dateKey,
            });
          }
        }

        for (const eId of a.invigilatorIds) {
          if (b.invigilatorIds.includes(eId)) {
            const edName = educatorMap.get(eId)?.name || eId;
            issues.push({
              severity: 'ERROR',
              code: 'INVIGILATOR_CLASH',
              message: `Invigilator ${edName} is double-booked on ${a.dateKey} (${a.courseCode} vs ${b.courseCode})`,
              entryIndices: [i, j],
              dateKey: a.dateKey,
            });
          }
        }
      }
    }

    const errorCount = issues.filter((i) => i.severity === 'ERROR').length;
    const warningCount = issues.filter((i) => i.severity === 'WARNING').length;

    return {
      valid: errorCount === 0,
      errorCount,
      warningCount,
      issues,
    };
  });
}

export async function autoArrangeExamTimetable(
  institutionId: string,
  userId: string,
  input: AutoArrangeExamTimetableInput,
  redisUrl?: string
): Promise<{ examTimetable: IExamTimetableDocument; validation: ExamValidationReport; unplacedCourses: string[] }> {
  return TenantContext.run(institutionId, async () => {
    const yearDoc = await AcademicYear.findOne({ _id: input.academicYearId, institutionId }).lean();
    if (!yearDoc) {
      throw new Error('AcademicYear not found');
    }

    const [cohorts, totalCohortCount, offerings, courses, venues, educators, projection] = await Promise.all([
      Cohort.find({ institutionId, _id: { $in: input.cohortIds } }).lean(),
      Cohort.countDocuments({ institutionId }),
      CourseOffering.find({ institutionId, cohortId: { $in: input.cohortIds } }).lean(),
      Course.find({ institutionId }).lean(),
      Venue.find({ institutionId }).sort({ capacity: -1 }).lean(),
      Educator.find({ institutionId }).lean(),
      resolveDateRange(institutionId, {
        from: input.startDateKey,
        to: input.endDateKey,
        academicYearId: input.academicYearId,
        includeSessions: false,
        redisUrl,
      }),
    ]);

    if (cohorts.length === 0) {
      throw new Error('No matching cohorts found for auto-arrange');
    }

    const courseMap = new Map(courses.map((c) => [c._id.toString(), c]));
    const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));
    const requestedCourseSet = input.courseIds?.length ? new Set(input.courseIds) : null;

    // Group offerings by courseId so cohorts sharing a course can sit together cleanly
    const courseToCohorts = new Map<string, Set<string>>();
    for (const off of offerings) {
      const crId = off.courseId.toString();
      if (requestedCourseSet && !requestedCourseSet.has(crId)) continue;
      if (!courseMap.has(crId)) continue;
      const set = courseToCohorts.get(crId) || new Set<string>();
      set.add(off.cohortId.toString());
      courseToCohorts.set(crId, set);
    }

    // If requested courseIds were supplied without offerings, add each requested course against target cohorts
    if (requestedCourseSet) {
      for (const crId of requestedCourseSet) {
        if (!courseToCohorts.has(crId) && courseMap.has(crId)) {
          courseToCohorts.set(crId, new Set(cohorts.map((c) => c._id.toString())));
        }
      }
    }

    const examsToPlace = Array.from(courseToCohorts.entries())
      .map(([courseId, cohortSet]) => ({
        courseId,
        course: courseMap.get(courseId)!,
        cohortIds: Array.from(cohortSet),
      }))
      .sort((a, b) => b.cohortIds.length - a.cohortIds.length || a.course.code.localeCompare(b.course.code));

    const candidateDates = projection.days
      .filter((d) => {
        if (d.isoWeekday === 7) return false;
        if (input.excludeHolidays) {
          if (d.classification === 'HOLIDAY' || d.classification === 'VACATION') return false;
        }
        return true;
      })
      .map((d) => d.dateKey);

    if (candidateDates.length === 0) {
      throw new Error('No eligible exam dates in selected window (all days are Sundays or holidays)');
    }

    const cohortDayCount = new Map<string, number>(); // `${cohortId}|${dateKey}`
    const cohortSlotBooked = new Set<string>(); // `${cohortId}|${dateKey}|${shiftIdx}`
    const venueSlotBooked = new Set<string>(); // `${venueId}|${dateKey}|${shiftIdx}`
    const educatorSlotBooked = new Set<string>(); // `${educatorId}|${dateKey}|${shiftIdx}`
    const educatorDutyCount = new Map<string, number>();

    const entries: ExamSessionEntry[] = [];
    const unplacedCourses: string[] = [];

    // Spread exams out evenly across available days
    let dateCursor = 0;

    for (const item of examsToPlace) {
      let placed = false;

      // Try combinations across all dates starting from rolling cursor to space cohorts cleanly
      for (let offset = 0; offset < candidateDates.length && !placed; offset++) {
        const dateKey = candidateDates[(dateCursor + offset) % candidateDates.length];

        // Check maxExamsPerCohortPerDay
        const dailyLimitHit = item.cohortIds.some(
          (cId) => (cohortDayCount.get(`${cId}|${dateKey}`) || 0) >= input.maxExamsPerCohortPerDay
        );
        if (dailyLimitHit) continue;

        for (let shiftIdx = 0; shiftIdx < input.shifts.length; shiftIdx++) {
          const shift = input.shifts[shiftIdx];
          const hasCohortOverlap = item.cohortIds.some((cId) =>
            cohortSlotBooked.has(`${cId}|${dateKey}|${shiftIdx}`)
          );
          if (hasCohortOverlap) continue;

          // Pick smallest sufficient set of free venues matching total headcount
          const headcount = item.cohortIds.reduce(
            (sum, cId) => sum + (cohortMap.get(cId)?.headcount || 30),
            0
          );
          const availableVenues = venues.filter(
            (v) => !venueSlotBooked.has(`${v._id.toString()}|${dateKey}|${shiftIdx}`)
          );
          const chosenVenues: string[] = [];
          let seats = 0;
          for (const v of availableVenues) {
            chosenVenues.push(v._id.toString());
            seats += v.capacity || 40;
            if (seats >= headcount) break;
          }

          // Pick invigilators (1 per assigned hall) balanced by total assigned duties
          const neededInvigilators = Math.max(1, chosenVenues.length);
          const freeEducators = educators
            .filter((e) => !educatorSlotBooked.has(`${e._id.toString()}|${dateKey}|${shiftIdx}`))
            .sort(
              (a, b) =>
                (educatorDutyCount.get(a._id.toString()) || 0) -
                (educatorDutyCount.get(b._id.toString()) || 0)
            );
          const chosenEducators = freeEducators
            .slice(0, neededInvigilators)
            .map((e) => e._id.toString());

          // Book slot
          for (const cId of item.cohortIds) {
            cohortDayCount.set(`${cId}|${dateKey}`, (cohortDayCount.get(`${cId}|${dateKey}`) || 0) + 1);
            cohortSlotBooked.add(`${cId}|${dateKey}|${shiftIdx}`);
          }
          for (const vId of chosenVenues) {
            venueSlotBooked.add(`${vId}|${dateKey}|${shiftIdx}`);
          }
          for (const eId of chosenEducators) {
            educatorSlotBooked.add(`${eId}|${dateKey}|${shiftIdx}`);
            educatorDutyCount.set(eId, (educatorDutyCount.get(eId) || 0) + 1);
          }

          entries.push({
            dateKey,
            startTime: shift.startTime,
            endTime: shift.endTime,
            shiftLabel: shift.label,
            courseId: item.courseId,
            courseCode: item.course.code,
            courseName: item.course.name,
            cohortIds: item.cohortIds,
            venueIds: chosenVenues,
            invigilatorIds: chosenEducators,
            examType: input.examType,
          });

          dateCursor = (dateCursor + offset + 1) % candidateDates.length;
          placed = true;
          break;
        }
      }

      if (!placed) {
        unplacedCourses.push(`${item.course.code} (${item.course.name})`);
      }
    }

    entries.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startTime.localeCompare(b.startTime));

    const scope: CalendarEventScope =
      totalCohortCount > 0 && input.cohortIds.length >= totalCohortCount ? 'INSTITUTE' : 'COHORT';

    const doc = await ExamTimetable.create({
      institutionId,
      academicYearId: input.academicYearId,
      termId: input.termId || undefined,
      name: input.name,
      examType: input.examType,
      startDateKey: input.startDateKey,
      endDateKey: input.endDateKey,
      status: 'DRAFT',
      suspendRegularClasses: input.suspendRegularClasses,
      blackoutVenues: input.blackoutVenues,
      blackoutEducators: input.blackoutEducators,
      scope,
      scopeIds: scope === 'COHORT' ? input.cohortIds : [],
      entries,
      createdBy: userId,
    });

    const validation = await validateExamEntries(institutionId, {
      academicYearId: input.academicYearId,
      startDateKey: input.startDateKey,
      endDateKey: input.endDateKey,
      entries,
      redisUrl,
    });

    return { examTimetable: doc, validation, unplacedCourses };
  });
}

export async function publishExamTimetable(
  institutionId: string,
  examTimetableId: string,
  userId: string,
  redisUrl?: string
): Promise<{ examTimetable: IExamTimetableDocument; validation: ExamValidationReport }> {
  return TenantContext.run(institutionId, async () => {
    if (!isValidObjectId(examTimetableId)) {
      throw new Error('Invalid ExamTimetable ID');
    }

    const examDoc = await ExamTimetable.findOne({ _id: examTimetableId, institutionId });
    if (!examDoc) {
      throw new Error('Exam timetable not found');
    }

    const plainEntries: ExamSessionEntry[] = examDoc.entries.map((e) => ({
      dateKey: e.dateKey,
      startTime: e.startTime,
      endTime: e.endTime,
      shiftLabel: e.shiftLabel,
      courseId: e.courseId?.toString(),
      courseCode: e.courseCode,
      courseName: e.courseName,
      cohortIds: (e.cohortIds || []).map((id) => id.toString()),
      venueIds: (e.venueIds || []).map((id) => id.toString()),
      invigilatorIds: (e.invigilatorIds || []).map((id) => id.toString()),
      examType: e.examType,
      notes: e.notes,
    }));

    const validation = await validateExamEntries(institutionId, {
      academicYearId: examDoc.academicYearId.toString(),
      startDateKey: examDoc.startDateKey,
      endDateKey: examDoc.endDateKey,
      entries: plainEntries,
      redisUrl,
    });

    if (!validation.valid) {
      const err = new Error(
        `Exam timetable has ${validation.errorCount} hard clash(es) that must be fixed before publishing`
      ) as Error & { validation?: ExamValidationReport; statusCode?: number };
      err.validation = validation;
      err.statusCode = 422;
      throw err;
    }

    // Create or update synchronized EXAM CalendarEvent covering targeted cohorts/window
    const cohortIdsAcrossEntries = Array.from(
      new Set(plainEntries.flatMap((e) => e.cohortIds))
    );
    const derivedScope: CalendarEventScope =
      examDoc.scope === 'INSTITUTE' && cohortIdsAcrossEntries.length > 0 && examDoc.scopeIds.length > 0
        ? 'COHORT'
        : examDoc.scope;
    const derivedScopeIds =
      derivedScope === 'COHORT' && examDoc.scopeIds.length === 0
        ? cohortIdsAcrossEntries
        : examDoc.scopeIds;

    let linkedEventId = examDoc.calendarEventId;
    if (linkedEventId) {
      const updated = await CalendarEvent.findOneAndUpdate(
        { _id: linkedEventId, institutionId },
        {
          $set: {
            academicYearId: examDoc.academicYearId,
            termId: examDoc.termId,
            title: `${examDoc.name} (${examDoc.examType})`,
            type: 'EXAM',
            startDateKey: examDoc.startDateKey,
            endDateKey: examDoc.endDateKey,
            affectsTeaching: examDoc.suspendRegularClasses,
            scope: derivedScope,
            scopeIds: derivedScopeIds,
            source: 'EXAM_TIMETABLE',
            confirmationStatus: 'CONFIRMED',
            overrideConfig: {
              blackoutVenues: examDoc.blackoutVenues,
              blackoutEducators: examDoc.blackoutEducators,
            },
          },
        },
        { returnDocument: 'after' }
      );
      if (!updated) {
        linkedEventId = undefined;
      }
    }

    if (!linkedEventId) {
      const createdEvent = await CalendarEvent.create({
        institutionId,
        academicYearId: examDoc.academicYearId,
        termId: examDoc.termId,
        title: `${examDoc.name} (${examDoc.examType})`,
        description: `Synchronized from Exam Timetable (${plainEntries.length} papers)`,
        type: 'EXAM',
        startDateKey: examDoc.startDateKey,
        endDateKey: examDoc.endDateKey,
        affectsTeaching: examDoc.suspendRegularClasses,
        scope: derivedScope,
        scopeIds: derivedScopeIds,
        source: 'EXAM_TIMETABLE',
        confirmationStatus: 'CONFIRMED',
        overrideConfig: {
          blackoutVenues: examDoc.blackoutVenues,
          blackoutEducators: examDoc.blackoutEducators,
        },
        createdBy: userId,
      });
      linkedEventId = createdEvent._id;
    }

    examDoc.status = 'PUBLISHED';
    examDoc.publishedAt = new Date();
    examDoc.calendarEventId = linkedEventId;
    await examDoc.save();

    await invalidateTenantCalendarCache(institutionId, redisUrl);
    return { examTimetable: examDoc, validation };
  });
}

export async function removeExamTimetableWithSync(
  institutionId: string,
  examTimetableId: string,
  redisUrl?: string
): Promise<boolean> {
  return TenantContext.run(institutionId, async () => {
    if (!isValidObjectId(examTimetableId)) return false;
    const examDoc = await ExamTimetable.findOneAndDelete({ _id: examTimetableId, institutionId });
    if (!examDoc) return false;

    if (examDoc.calendarEventId) {
      await CalendarEvent.deleteOne({ _id: examDoc.calendarEventId, institutionId });
    }
    await invalidateTenantCalendarCache(institutionId, redisUrl);
    return true;
  });
}
