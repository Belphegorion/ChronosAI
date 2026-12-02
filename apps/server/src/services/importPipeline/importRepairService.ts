import { Types } from 'mongoose';
import {
  cloneDefaultTimeConfig,
  type SolveRequestPayload,
  type TimeConfig,
} from '@chronosai/shared-types';
import { Institution } from '../../models/index.js';
import { dispatchSolveRequest } from '../../solver/timetableSolverAdapter.js';
import { TenantContext } from '../../tenancy/tenantContext.js';
import type { MappedSlotDraft, RepairDiffEntry } from './types.js';

/**
 * Repairs conflicting slots inside an imported timetable using the Google OR-Tools CP-SAT solver
 * by freezing non-conflicting slots as `fixedSessions` and passing conflicting slots as
 * `warmStartSessions` with `incrementalMode: true`.
 */
export async function repairImportedTimetableWithSolver(
  institutionId: string,
  slots: MappedSlotDraft[],
  conflictingSlotIds: Set<string>,
  solverUrl: string,
  proposedTimeConfig?: Partial<TimeConfig>
): Promise<{
  repairedSlots: MappedSlotDraft[];
  diff: RepairDiffEntry[];
  solverStatus: string;
  solveTimeMs: number;
}> {
  const inst = await TenantContext.run(institutionId, async () =>
    Institution.findById(institutionId).lean()
  );
  const baseTc = cloneDefaultTimeConfig();
  const timeConfig: TimeConfig = {
    days: proposedTimeConfig?.days?.length
      ? proposedTimeConfig.days
      : inst?.timeConfig?.days || baseTc.days,
    dayStart: proposedTimeConfig?.dayStart || inst?.timeConfig?.dayStart || baseTc.dayStart,
    slotMinutes:
      proposedTimeConfig?.slotMinutes || inst?.timeConfig?.slotMinutes || baseTc.slotMinutes,
    slotsPerDay:
      proposedTimeConfig?.slotsPerDay || inst?.timeConfig?.slotsPerDay || baseTc.slotsPerDay,
    breaks: proposedTimeConfig?.breaks || inst?.timeConfig?.breaks || baseTc.breaks,
  };

  const vtDefaultId = new Types.ObjectId().toString();
  const vtLabId = new Types.ObjectId().toString();
  const deptId = new Types.ObjectId().toString();
  const progId = new Types.ObjectId().toString();

  const cohortIds = new Map<string, string>();
  const educatorIds = new Map<string, string>();
  const venueIds = new Map<string, string>();
  const courseIds = new Map<string, string>();

  const getOrMake = (map: Map<string, string>, raw: string, fallback: string): string => {
    const key = (raw || fallback).trim().toLowerCase();
    let id = map.get(key);
    if (!id) {
      id = new Types.ObjectId().toString();
      map.set(key, id);
    }
    return id;
  };

  // Ensure every slot has a distinct offering or grouped offering matching exact sessions
  const offerings: SolveRequestPayload['offerings'] = [];
  const fixedSessions: NonNullable<SolveRequestPayload['fixedSessions']> = [];
  const warmStartSessions: NonNullable<SolveRequestPayload['warmStartSessions']> = [];
  const slotByOfferingId = new Map<string, MappedSlotDraft>();

  for (const s of slots) {
    const coId = getOrMake(cohortIds, s.cohortRaw, 'DEFAULT-COHORT');
    const edId = getOrMake(educatorIds, s.educatorRaw || `TBA-${s.slotId}`, 'TBA');
    const isLab = s.sessionType === 'PRACTICAL' || s.duration > 1;
    const reqVtId = isLab ? vtLabId : vtDefaultId;
    const venKey = (s.venueRaw || (isLab ? 'LAB-DEFAULT' : 'LH-DEFAULT')).trim().toLowerCase();
    const venId = getOrMake(venueIds, venKey, venKey);
    const crsId = getOrMake(courseIds, s.courseCodeRaw || s.courseRaw, s.courseRaw);

    const offId = new Types.ObjectId().toString();
    slotByOfferingId.set(offId, s);

    offerings.push({
      id: offId,
      courseId: crsId,
      courseCode: s.courseCodeRaw || s.courseRaw,
      courseName: s.courseNameRaw || s.courseRaw,
      cohortId: coId,
      educatorId: edId,
      sessionsPerWeek: 1,
      sessionDurationSlots: s.duration,
      requiredVenueTypeId: reqVtId,
    });

    const isConflicting =
      conflictingSlotIds.has(s.slotId) ||
      !timeConfig.days.includes(s.day) ||
      s.startSlot + s.duration > timeConfig.slotsPerDay;

    const hint = {
      courseOfferingId: offId,
      venueId: venId,
      dayOfWeek: s.day,
      startSlotIndex: s.startSlot,
      durationSlots: s.duration,
    };

    if (isConflicting) {
      warmStartSessions.push(hint);
    } else {
      fixedSessions.push(hint);
    }
  }

  // Track which venueType each venue needs (add spare venues if needed for repairs)
  const venueTypeByVenueKey = new Map<string, string>();
  for (const s of slots) {
    const isLab = s.sessionType === 'PRACTICAL' || s.duration > 1;
    const venKey = (s.venueRaw || (isLab ? 'LAB-DEFAULT' : 'LH-DEFAULT')).trim().toLowerCase();
    if (!venueTypeByVenueKey.has(venKey)) {
      venueTypeByVenueKey.set(venKey, isLab ? vtLabId : vtDefaultId);
    }
  }

  const venueIdToRaw = new Map<string, string>();
  const venuesPayload: SolveRequestPayload['venues'] = Array.from(venueIds.entries()).map(
    ([key, id]) => {
      const display = slots.find(
        (s) => (s.venueRaw || '').trim().toLowerCase() === key
      )?.venueRaw || key.toUpperCase();
      venueIdToRaw.set(id, display);
      return {
        id,
        code: display.toUpperCase(),
        name: display,
        capacity: 100,
        venueTypeId: venueTypeByVenueKey.get(key) || vtDefaultId,
        isSpare: false,
        unavailableSlots: [],
      };
    }
  );

  // Add one overflow venue per venueType so venue double-bookings can be repaired cleanly if needed
  const overflowLectureId = new Types.ObjectId().toString();
  const overflowLabId = new Types.ObjectId().toString();
  venueIdToRaw.set(overflowLectureId, 'OVERFLOW-HALL');
  venueIdToRaw.set(overflowLabId, 'OVERFLOW-LAB');
  venuesPayload.push(
    {
      id: overflowLectureId,
      code: 'OVERFLOW-HALL',
      capacity: 120,
      venueTypeId: vtDefaultId,
      isSpare: true,
      unavailableSlots: [],
    },
    {
      id: overflowLabId,
      code: 'OVERFLOW-LAB',
      capacity: 120,
      venueTypeId: vtLabId,
      isSpare: true,
      unavailableSlots: [],
    }
  );

  const payload: SolveRequestPayload = {
    institutionId,
    timetableId: new Types.ObjectId().toString(),
    academicYear: inst?.academicYear || '2026-2027',
    term: inst?.term || 'ODD',
    timeConfig,
    cohorts: Array.from(cohortIds.entries()).map(([key, id]) => ({
      id,
      departmentId: deptId,
      programId: progId,
      code: key.toUpperCase(),
      name: key.toUpperCase(),
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 60,
    })),
    studentGroups: [],
    educators: Array.from(educatorIds.entries()).map(([key, id]) => ({
      id,
      employeeCode: key.toUpperCase().slice(0, 20),
      name: key,
      maxHoursPerDay: Math.max(6, timeConfig.slotsPerDay),
      maxHoursPerWeek: Math.max(30, timeConfig.slotsPerDay * timeConfig.days.length),
      unavailableSlots: [],
      preferredSlots: [],
    })),
    venues: venuesPayload,
    courses: Array.from(courseIds.entries()).map(([key, id]) => ({
      id,
      departmentId: deptId,
      code: key.toUpperCase(),
      name: key,
      type: 'THEORY',
    })),
    offerings,
    electiveBaskets: [],
    hodRules: [],
    solveOptions: {
      timeLimitSeconds: 15,
      searchWorkers: 2,
      randomSeed: 42,
      incrementalMode: true,
      stabilityWeight: 40,
    },
    fixedSessions,
    warmStartSessions,
  };

  const result = await dispatchSolveRequest(payload, solverUrl, 1);

  if (result.status !== 'OPTIMAL' && result.status !== 'FEASIBLE') {
    const err: any = new Error(
      result.musExplanation ||
        `Solver could not repair all conflicts automatically (status: ${result.status}). Fix remaining hard constraints inline.`
    );
    err.status = 422;
    err.type = 'https://chronosai.internal/errors/import-repair-infeasible';
    err.title = 'Automatic Solver Repair Infeasible';
    throw err;
  }

  const repairedBySlotId = new Map<string, MappedSlotDraft>();
  const diff: RepairDiffEntry[] = [];

  for (const solved of result.sessions || []) {
    const orig = slotByOfferingId.get(solved.courseOfferingId);
    if (!orig) continue;

    const newDay = solved.dayOfWeek ?? orig.day;
    const newSlot = solved.startSlotIndex ?? orig.startSlot;
    const newDuration = solved.durationSlots ?? orig.duration;
    const newVenueRaw = venueIdToRaw.get(solved.venueId) || orig.venueRaw;

    const changed =
      newDay !== orig.day ||
      newSlot !== orig.startSlot ||
      newDuration !== orig.duration ||
      newVenueRaw.toLowerCase() !== (orig.venueRaw || '').toLowerCase();

    diff.push({
      slotId: orig.slotId,
      courseRaw: orig.courseRaw,
      cohortRaw: orig.cohortRaw,
      educatorRaw: orig.educatorRaw,
      before: {
        day: orig.day,
        startSlot: orig.startSlot,
        duration: orig.duration,
        venueRaw: orig.venueRaw,
      },
      after: {
        day: newDay,
        startSlot: newSlot,
        duration: newDuration,
        venueRaw: newVenueRaw,
      },
      changed,
    });

    repairedBySlotId.set(orig.slotId, {
      ...orig,
      day: newDay,
      startSlot: newSlot,
      duration: newDuration,
      venueRaw: newVenueRaw,
    });
  }

  const repairedSlots = slots.map((s) => repairedBySlotId.get(s.slotId) || s);
  return {
    repairedSlots,
    diff,
    solverStatus: result.status,
    solveTimeMs: result.solveTimeMs,
  };
}
