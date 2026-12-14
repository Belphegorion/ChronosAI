import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import {
  cloneDefaultTimeConfig,
  normalizeWorkingWeekConfig,
  type ImportCommitOptionsSchema,
} from '@chronosai/shared-types';
import type { z } from 'zod';
import {
  AcademicYear,
  CalendarDayException,
  Cohort,
  Course,
  CourseOffering,
  Department,
  Educator,
  ImportIssue,
  ImportSession,
  Institution,
  Program,
  Term,
  Timetable,
  TimetableSlot,
  Venue,
  VenueType,
  syncTimetableSlots,
} from '../../models/index.js';
import { TenantContext } from '../../tenancy/tenantContext.js';
import { recordAuditLog } from '../../utils/auditLogger.js';
import { buildXlsxBuffer } from '../../utils/xlsxCodec.js';
import { invalidateTenantCalendarCache } from '../calendarCacheService.js';
import type { MappedSlotDraft } from './types.js';

export type ImportCommitOptions = z.infer<typeof ImportCommitOptionsSchema>;

export function resolvePrivateImportStorageDir(configDir?: string): string {
  return path.resolve(configDir || process.env.IMPORT_STORAGE_DIR || 'private_uploads/imports');
}

export function saveUploadedImportFile(
  institutionId: string,
  sessionId: string,
  originalFilename: string,
  buffer: Buffer,
  configDir?: string
): string {
  const dir = resolvePrivateImportStorageDir(configDir);
  fs.mkdirSync(dir, { recursive: true });
  const safeBase = path.basename(originalFilename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const target = path.join(dir, `${institutionId}_${sessionId}_${safeBase}`);
  fs.writeFileSync(target, buffer);
  return target;
}

export function deleteUploadedImportFile(storagePath?: string): void {
  if (!storagePath) return;
  try {
    if (fs.existsSync(storagePath)) {
      fs.unlinkSync(storagePath);
    }
  } catch {
    // Best-effort cleanup
  }
}

export function computeBufferSha256(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function makeNaturalCode(raw: string, prefix: string, existing: Set<string>): string {
  const base = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20) || `${prefix}-1`;
  if (!existing.has(base)) {
    existing.add(base);
    return base;
  }
  let idx = 2;
  while (existing.has(`${base.slice(0, 16)}-${idx}`)) idx++;
  const candidate = `${base.slice(0, 16)}-${idx}`;
  existing.add(candidate);
  return candidate;
}

export async function commitImportSession(
  institutionId: string,
  sessionId: string,
  actorUserId: string,
  options: ImportCommitOptions,
  reqMeta?: { ipAddress?: string; userAgent?: string }
): Promise<{
  session: any;
  timetable: any;
  ledger: NonNullable<any>;
}> {
  return executeCommit(institutionId, sessionId, actorUserId, options, reqMeta, true);
}

async function executeCommit(
  institutionId: string,
  sessionId: string,
  actorUserId: string,
  options: ImportCommitOptions,
  reqMeta: { ipAddress?: string; userAgent?: string } | undefined,
  allowTxn: boolean
): Promise<{
  session: any;
  timetable: any;
  ledger: NonNullable<any>;
}> {
  return TenantContext.run(institutionId, async () => {
    const importSess = await ImportSession.findById(sessionId);
    if (!importSess) {
      const err: any = new Error(`Import session '${sessionId}' not found`);
      err.status = 404;
      throw err;
    }
    if (importSess.status === 'COMMITTED' && importSess.committedTimetableId) {
      const existingTt = await Timetable.findById(importSess.committedTimetableId).lean();
      return {
        session: importSess.toObject(),
        timetable: existingTt,
        ledger: importSess.createdEntityLedger || {},
      };
    }
    if (
      importSess.status === 'CANCELLED' ||
      importSess.status === 'ROLLED_BACK' ||
      importSess.status === 'PROCESSING' ||
      importSess.status === 'FAILED'
    ) {
      const err: any = new Error(`Cannot commit import session in status '${importSess.status}'.`);
      err.status = 409;
      throw err;
    }

    const mappedSlots = (importSess.mappedSlots || []) as MappedSlotDraft[];
    if (mappedSlots.length === 0) {
      const err: any = new Error('Import session contains zero mapped slots to commit.');
      err.status = 422;
      throw err;
    }

    const openErrors = await ImportIssue.countDocuments({
      importSessionId: importSess._id,
      severity: 'ERROR',
      resolutionStatus: 'OPEN',
    });

    if (openErrors > 0 && options.publishImmediately) {
      const err: any = new Error(
        `Cannot publish timetable with ${openErrors} unresolved hard conflict(s). Resolve or run Solver Repair first, or commit as DRAFT with acknowledgeDraftWarnings.`
      );
      err.status = 422;
      err.title = 'Unresolved Import Hard Conflicts';
      throw err;
    }
    if (openErrors > 0 && !options.acknowledgeDraftWarnings) {
      const err: any = new Error(
        `Import still has ${openErrors} unresolved hard conflict(s). Resolve them, repair via OR-Tools, or acknowledge draft commit.`
      );
      err.status = 422;
      throw err;
    }

    const inst = await Institution.findById(institutionId);
    if (!inst) {
      const err: any = new Error('Institution not found');
      err.status = 404;
      throw err;
    }

    const previousInstitutionSnapshot: Record<string, any> = {
      timeConfig: inst.timeConfig ? JSON.parse(JSON.stringify(inst.timeConfig)) : undefined,
      workingWeekConfig: inst.workingWeekConfig
        ? JSON.parse(JSON.stringify(inst.workingWeekConfig))
        : undefined,
      academicYear: inst.academicYear,
      term: inst.term,
      onboarding: inst.onboarding ? JSON.parse(JSON.stringify(inst.onboarding)) : undefined,
      archivedTimetableIds: [] as string[],
    };

    const ledger = {
      departmentIds: [] as string[],
      programIds: [] as string[],
      cohortIds: [] as string[],
      venueTypeIds: [] as string[],
      venueIds: [] as string[],
      educatorIds: [] as string[],
      courseIds: [] as string[],
      offeringIds: [] as string[],
      timetableId: undefined as string | undefined,
    };

    // Execute with Mongoose session transaction when supported, else ledger-tracked compensation
    let dbSession: mongoose.ClientSession | null = null;
    let useTxn = false;
    if (allowTxn) {
      try {
        dbSession = await mongoose.startSession();
        dbSession.startTransaction();
        useTxn = true;
      } catch {
        dbSession = null;
        useTxn = false;
      }
    }

    const saveOpts = () => (useTxn && dbSession ? { session: dbSession } : undefined);

    try {
      // Optionally apply inferred TimeConfig to Institution
      if (options.applyProposedTimeConfig && importSess.proposedTimeConfig) {
        const ptc = importSess.proposedTimeConfig;
        const baseTc = cloneDefaultTimeConfig();
        const nextSlotsPerDay = Number(ptc.slotsPerDay) || inst.timeConfig?.slotsPerDay || baseTc.slotsPerDay;
        const rawBreaks = Array.isArray(ptc.breaks) ? ptc.breaks : inst.timeConfig?.breaks || baseTc.breaks;
        const nextTc = {
          days: Array.isArray(ptc.days) && ptc.days.length ? ptc.days : inst.timeConfig?.days || baseTc.days,
          dayStart: ptc.dayStart || inst.timeConfig?.dayStart || baseTc.dayStart,
          slotMinutes: Number(ptc.slotMinutes) || inst.timeConfig?.slotMinutes || baseTc.slotMinutes,
          slotsPerDay: nextSlotsPerDay,
          breaks: rawBreaks.filter((b: any) => b && b.afterSlot >= 0 && b.afterSlot < nextSlotsPerDay),
        };
        inst.timeConfig = nextTc;
        inst.workingWeekConfig = normalizeWorkingWeekConfig(
          inst.workingWeekConfig,
          nextTc.days,
          nextTc.slotsPerDay
        );
      }

      if (options.academicYear) inst.academicYear = options.academicYear;
      if (options.term && ['ODD', 'EVEN', 'ANNUAL', 'SUMMER'].includes(options.term)) {
        inst.term = options.term as any;
      }
      if (options.markOnboardingComplete) {
        inst.onboarding = {
          ...(inst.onboarding || {}),
          status: 'complete',
          completedAt: new Date(),
        };
      }
      await inst.save(saveOpts());

      // Load existing reference entities
      const [
        existingDepts,
        existingProgs,
        existingCohorts,
        existingVts,
        existingVenues,
        existingEds,
        existingCourses,
        existingOfferings,
        activeYear,
        activeTerm,
      ] = await Promise.all([
        Department.find({}).lean(),
        Program.find({}).lean(),
        Cohort.find({}).lean(),
        VenueType.find({}).lean(),
        Venue.find({}).lean(),
        Educator.find({}).lean(),
        Course.find({}).lean(),
        CourseOffering.find({}).lean(),
        AcademicYear.findOne({ status: 'ACTIVE' }).lean(),
        Term.findOne({ status: 'ACTIVE' }).lean(),
      ]);

      // Ensure default Department, Program, VenueTypes exist
      let defaultDept = existingDepts[0];
      if (!defaultDept) {
        const created = await Department.create(
          [{ institutionId: inst._id, name: 'General Academics', code: 'GEN' }],
          saveOpts()
        );
        defaultDept = created[0].toObject();
        ledger.departmentIds.push(defaultDept._id.toString());
      }

      let defaultProg = existingProgs[0];
      if (!defaultProg) {
        const created = await Program.create(
          [
            {
              institutionId: inst._id,
              departmentId: defaultDept._id,
              name: 'Undergraduate Program',
              code: 'UG',
              durationYears: 4,
            },
          ],
          saveOpts()
        );
        defaultProg = created[0].toObject();
        ledger.programIds.push(defaultProg._id.toString());
      }

      const vtByCode = new Map(existingVts.map((v) => [v.code.toUpperCase(), v]));
      let lectureVt = vtByCode.get('LECTURE_HALL') || vtByCode.get('LH') || existingVts[0];
      if (!lectureVt) {
        const created = await VenueType.create(
          [
            {
              institutionId: inst._id,
              code: 'LECTURE_HALL',
              name: 'Lecture Hall',
              isSpecialized: false,
            },
          ],
          saveOpts()
        );
        lectureVt = created[0].toObject();
        ledger.venueTypeIds.push(lectureVt._id.toString());
      }
      let labVt = vtByCode.get('COMPUTER_LAB') || vtByCode.get('LAB');
      if (!labVt) {
        const created = await VenueType.create(
          [
            {
              institutionId: inst._id,
              code: 'COMPUTER_LAB',
              name: 'Laboratory',
              isSpecialized: true,
            },
          ],
          saveOpts()
        );
        labVt = created[0].toObject();
        ledger.venueTypeIds.push(labVt._id.toString());
      }

      // Entity caches for lookup & creation
      const cohortMap = new Map<string, any>();
      const cohortCodes = new Set<string>();
      for (const c of existingCohorts) {
        cohortMap.set(c.code.toLowerCase(), c);
        cohortMap.set(c.name.toLowerCase(), c);
        cohortCodes.add(c.code.toUpperCase());
      }

      const educatorMap = new Map<string, any>();
      const educatorCodes = new Set<string>();
      for (const e of existingEds) {
        educatorMap.set(e.name.toLowerCase(), e);
        educatorMap.set(e.employeeCode.toLowerCase(), e);
        educatorCodes.add(e.employeeCode.toUpperCase());
      }

      const venueMap = new Map<string, any>();
      const venueCodes = new Set<string>();
      for (const v of existingVenues) {
        venueMap.set(v.code.toLowerCase(), v);
        venueMap.set(v.name.toLowerCase(), v);
        venueCodes.add(v.code.toUpperCase());
      }

      const courseMap = new Map<string, any>();
      const courseCodes = new Set<string>();
      for (const cr of existingCourses) {
        courseMap.set(cr.code.toLowerCase(), cr);
        courseMap.set(cr.name.toLowerCase(), cr);
        courseCodes.add(cr.code.toUpperCase());
      }

      const offeringByTuple = new Map<string, any>();
      for (const off of existingOfferings) {
        offeringByTuple.set(
          `${off.courseId.toString()}::${off.cohortId.toString()}::${off.educatorId.toString()}::${off.sessionDurationSlots}`,
          off
        );
      }

      // First resolve/create entities per unique raw value
      const slotOfferingAccumulator = new Map<string, { slots: MappedSlotDraft[]; course: any; cohort: any; educator: any; vtId: Types.ObjectId }>();

      for (const s of mappedSlots) {
        const coKey = (s.cohortRaw || 'DEFAULT-COHORT').trim().toLowerCase();
        let cohort = cohortMap.get(coKey);
        if (!cohort) {
          const code = makeNaturalCode(s.cohortRaw || 'DEFAULT', 'COH', cohortCodes);
          const created = await Cohort.create(
            [
              {
                institutionId: inst._id,
                departmentId: defaultDept._id,
                programId: defaultProg._id,
                code,
                name: s.cohortRaw || code,
                academicYear: 1,
                semester: 1,
                section: code.slice(-1) || 'A',
                headcount: 60,
              },
            ],
            saveOpts()
          );
          cohort = created[0].toObject();
          cohortMap.set(coKey, cohort);
          cohortMap.set(code.toLowerCase(), cohort);
          ledger.cohortIds.push(cohort._id.toString());
        }

        const edRawName = s.educatorRaw?.trim() || 'TBA Instructor';
        const edKey = edRawName.toLowerCase();
        let educator = educatorMap.get(edKey);
        if (!educator) {
          const empCode = makeNaturalCode(edRawName, 'FAC', educatorCodes);
          // IMPORTANT: Email stays undefined unless explicitly provided (no synthetic fake emails!)
          const created = await Educator.create(
            [
              {
                institutionId: inst._id,
                departmentId: defaultDept._id,
                employeeCode: empCode,
                name: edRawName,
                maxHoursPerDay: 4,
                maxHoursPerWeek: 18,
                sourceImportSessionId: importSess._id,
              },
            ],
            saveOpts()
          );
          educator = created[0].toObject();
          educatorMap.set(edKey, educator);
          educatorMap.set(empCode.toLowerCase(), educator);
          ledger.educatorIds.push(educator._id.toString());
        }

        const isLab = s.sessionType === 'PRACTICAL' || s.duration > 1;
        const venRawName = s.venueRaw?.trim() || (isLab ? 'IMPORTED-LAB' : 'IMPORTED-HALL');
        const venKey = venRawName.toLowerCase();
        let venue = venueMap.get(venKey);
        if (!venue) {
          const vCode = makeNaturalCode(venRawName, 'RM', venueCodes);
          const targetVt = isLab || /lab/i.test(venRawName) ? labVt : lectureVt;
          const created = await Venue.create(
            [
              {
                institutionId: inst._id,
                code: vCode,
                name: venRawName,
                building: 'Main Campus',
                floor: 1,
                capacity: 75,
                venueTypeId: targetVt._id,
              },
            ],
            saveOpts()
          );
          venue = created[0].toObject();
          venueMap.set(venKey, venue);
          venueMap.set(vCode.toLowerCase(), venue);
          ledger.venueIds.push(venue._id.toString());
        }

        const crsLookup = (s.courseCodeRaw || s.courseRaw).trim().toLowerCase();
        let course = courseMap.get(crsLookup) || courseMap.get(s.courseRaw.trim().toLowerCase());
        if (!course) {
          const cCode = makeNaturalCode(s.courseCodeRaw || s.courseRaw, 'CRS', courseCodes);
          const created = await Course.create(
            [
              {
                institutionId: inst._id,
                departmentId: defaultDept._id,
                code: cCode,
                name: s.courseNameRaw || s.courseRaw || cCode,
                type: isLab ? 'LAB' : s.sessionType === 'TUTORIAL' ? 'THEORY' : 'THEORY',
                lectureHours: isLab ? 0 : 3,
                tutorialHours: 0,
                practicalHours: isLab ? 2 : 0,
                requiredVenueTypeId: isLab ? labVt._id : lectureVt._id,
              },
            ],
            saveOpts()
          );
          course = created[0].toObject();
          courseMap.set(crsLookup, course);
          courseMap.set(cCode.toLowerCase(), course);
          ledger.courseIds.push(course._id.toString());
        }

        const accKey = `${course._id.toString()}::${cohort._id.toString()}::${educator._id.toString()}::${s.duration}`;
        const existingGroup = slotOfferingAccumulator.get(accKey);
        if (existingGroup) {
          existingGroup.slots.push(s);
        } else {
          slotOfferingAccumulator.set(accKey, {
            slots: [s],
            course,
            cohort,
            educator,
            vtId: isLab ? labVt._id : lectureVt._id,
          });
        }
      }

      const sessionsToPersist: any[] = [];

      for (const [accKey, group] of slotOfferingAccumulator.entries()) {
        let offering = offeringByTuple.get(accKey);
        if (!offering) {
          const created = await CourseOffering.create(
            [
              {
                institutionId: inst._id,
                courseId: group.course._id,
                cohortId: group.cohort._id,
                educatorId: group.educator._id,
                sessionsPerWeek: Math.max(1, group.slots.length),
                sessionDurationSlots: group.slots[0].duration,
                requiredVenueTypeId: group.vtId,
              },
            ],
            saveOpts()
          );
          offering = created[0].toObject();
          offeringByTuple.set(accKey, offering);
          ledger.offeringIds.push(offering._id.toString());
        }

        for (const s of group.slots) {
          const isLab = s.sessionType === 'PRACTICAL' || s.duration > 1;
          const venRawName = s.venueRaw?.trim() || (isLab ? 'IMPORTED-LAB' : 'IMPORTED-HALL');
          const venue = venueMap.get(venRawName.toLowerCase());
          sessionsToPersist.push({
            _id: new Types.ObjectId(),
            courseOfferingId: offering._id,
            courseId: group.course._id,
            cohortId: group.cohort._id,
            educatorId: group.educator._id,
            venueId: venue._id,
            day: s.day,
            slot: s.startSlot,
            duration: s.duration,
            dayOfWeek: s.day,
            startSlotIndex: s.startSlot,
            durationSlots: s.duration,
            sessionType: s.sessionType,
          });
        }
      }

      const academicYear = options.academicYear || inst.academicYear || '2026-2027';
      const term = options.term || inst.term || 'ODD';
      const latestTt = await Timetable.findOne({ academicYear, term }).sort({ version: -1 }).lean();
      const nextVersion = latestTt ? latestTt.version + 1 : 1;

      const shouldPublish = Boolean(options.publishImmediately && openErrors === 0);
      if (shouldPublish) {
        const previouslyPublished = await Timetable.find({ academicYear, term, status: 'PUBLISHED' })
          .select('_id')
          .lean();
        if (previouslyPublished.length > 0) {
          previousInstitutionSnapshot.archivedTimetableIds = previouslyPublished.map((t) =>
            t._id.toString()
          );
        }
        await Timetable.updateMany(
          { academicYear, term, status: 'PUBLISHED' },
          { $set: { status: 'ARCHIVED' } },
          saveOpts()
        );
      } else if (openErrors > 0) {
        // Guard TimetableSlot partial unique indexes when intentionally committing an un-repaired DRAFT
        const occEdu = new Set<string>();
        const occVen = new Set<string>();
        const occCoh = new Set<string>();
        for (const sessItem of sessionsToPersist) {
          let clashes = false;
          for (let off = 0; off < sessItem.duration; off++) {
            const p = sessItem.slot + off;
            const ek = `${sessItem.educatorId.toString()}::${sessItem.day}::${p}`;
            const vk = `${sessItem.venueId.toString()}::${sessItem.day}::${p}`;
            const ck = `${sessItem.cohortId.toString()}::${sessItem.day}::${p}`;
            if (occEdu.has(ek) || occVen.has(vk) || occCoh.has(ck)) {
              clashes = true;
              break;
            }
          }
          if (clashes) {
            sessItem.isOverridden = true;
            sessItem.overrideReason = 'Imported with acknowledged draft conflict';
          } else {
            for (let off = 0; off < sessItem.duration; off++) {
              const p = sessItem.slot + off;
              occEdu.add(`${sessItem.educatorId.toString()}::${sessItem.day}::${p}`);
              occVen.add(`${sessItem.venueId.toString()}::${sessItem.day}::${p}`);
              occCoh.add(`${sessItem.cohortId.toString()}::${sessItem.day}::${p}`);
            }
          }
        }
      }

      const createdTtDocs = await Timetable.create(
        [
          {
            institutionId: inst._id,
            academicYear,
            term,
            academicYearId: activeYear?._id,
            termId: activeTerm?._id,
            origin: 'IMPORT',
            importSessionId: importSess._id,
            status: shouldPublish ? 'PUBLISHED' : 'DRAFT',
            version: nextVersion,
            publishedAt: shouldPublish ? new Date() : undefined,
            publishedBy: shouldPublish ? new Types.ObjectId(actorUserId) : undefined,
            sessions: sessionsToPersist,
            metrics: {
              solverStatus: 'FEASIBLE',
              solveTimeMs: 0,
              objectiveValue: importSess.auditSummary?.score ?? 100,
              gapPercent: 0,
            },
          },
        ],
        saveOpts()
      );
      const createdTt = createdTtDocs[0];
      ledger.timetableId = createdTt._id.toString();

      await syncTimetableSlots(createdTt, new Set());

      importSess.status = 'COMMITTED';
      importSess.progress = 100;
      importSess.committedTimetableId = createdTt._id;
      importSess.createdEntityLedger = ledger;
      importSess.previousInstitutionSnapshot = previousInstitutionSnapshot;
      await importSess.save(saveOpts());

      if (useTxn && dbSession) {
        await dbSession.commitTransaction();
      }

      await invalidateTenantCalendarCache(institutionId);
      await recordAuditLog({
        institutionId,
        userId: actorUserId,
        action: 'IMPORT_COMMITTED',
        resourceType: 'ImportSession',
        resourceId: importSess._id.toString(),
        diff: {
          timetableId: createdTt._id.toString(),
          status: createdTt.status,
          sessionsCount: sessionsToPersist.length,
          createdCounts: {
            cohorts: ledger.cohortIds.length,
            educators: ledger.educatorIds.length,
            courses: ledger.courseIds.length,
            venues: ledger.venueIds.length,
          },
        },
        ipAddress: reqMeta?.ipAddress,
        userAgent: reqMeta?.userAgent,
      });

      return {
        session: importSess.toObject(),
        timetable: createdTt.toObject(),
        ledger,
      };
    } catch (err: any) {
      if (useTxn && dbSession) {
        await dbSession.abortTransaction().catch(() => undefined);
      } else {
        // Standalone MongoDB compensating rollback
        if (ledger.timetableId) {
          await TimetableSlot.deleteMany({ timetableId: ledger.timetableId }).catch(() => undefined);
          await Timetable.deleteOne({ _id: ledger.timetableId }).catch(() => undefined);
        }
        if (ledger.offeringIds.length) {
          await CourseOffering.deleteMany({ _id: { $in: ledger.offeringIds } }).catch(() => undefined);
        }
        if (ledger.courseIds.length) {
          await Course.deleteMany({ _id: { $in: ledger.courseIds } }).catch(() => undefined);
        }
        if (ledger.educatorIds.length) {
          await Educator.deleteMany({ _id: { $in: ledger.educatorIds } }).catch(() => undefined);
        }
        if (ledger.venueIds.length) {
          await Venue.deleteMany({ _id: { $in: ledger.venueIds } }).catch(() => undefined);
        }
        if (ledger.venueTypeIds.length) {
          await VenueType.deleteMany({ _id: { $in: ledger.venueTypeIds } }).catch(() => undefined);
        }
        if (ledger.cohortIds.length) {
          await Cohort.deleteMany({ _id: { $in: ledger.cohortIds } }).catch(() => undefined);
        }
        if (ledger.programIds.length) {
          await Program.deleteMany({ _id: { $in: ledger.programIds } }).catch(() => undefined);
        }
        if (ledger.departmentIds.length) {
          await Department.deleteMany({ _id: { $in: ledger.departmentIds } }).catch(() => undefined);
        }
        await Institution.updateOne(
          { _id: inst._id },
          {
            $set: {
              timeConfig: previousInstitutionSnapshot.timeConfig,
              workingWeekConfig: previousInstitutionSnapshot.workingWeekConfig,
              academicYear: previousInstitutionSnapshot.academicYear,
              term: previousInstitutionSnapshot.term,
              onboarding: previousInstitutionSnapshot.onboarding,
            },
          }
        ).catch(() => undefined);
        if (
          Array.isArray(previousInstitutionSnapshot.archivedTimetableIds) &&
          previousInstitutionSnapshot.archivedTimetableIds.length > 0
        ) {
          await Timetable.updateMany(
            {
              _id: {
                $in: previousInstitutionSnapshot.archivedTimetableIds.map(
                  (tid: string) => new Types.ObjectId(tid)
                ),
              },
              status: 'ARCHIVED',
            },
            { $set: { status: 'PUBLISHED' } }
          ).catch(() => undefined);
        }
      }

      const errMsg = String(err?.message || '');
      const isTxnUnsupported =
        errMsg.includes('Transaction numbers are only allowed') ||
        errMsg.includes('does not support retryable writes') ||
        errMsg.includes('replica set') ||
        err?.code === 20;
      if (allowTxn && isTxnUnsupported) {
        if (dbSession) await dbSession.endSession().catch(() => undefined);
        return executeCommit(institutionId, sessionId, actorUserId, options, reqMeta, false);
      }
      throw err;
    } finally {
      if (dbSession) {
        await dbSession.endSession().catch(() => undefined);
      }
    }
  });
}

export async function rollbackImportSession(
  institutionId: string,
  sessionId: string,
  actorUserId: string,
  reqMeta?: { ipAddress?: string; userAgent?: string }
): Promise<{ rolledBack: boolean; deletedCounts: Record<string, number> }> {
  return TenantContext.run(institutionId, async () => {
    const importSess = await ImportSession.findById(sessionId);
    if (!importSess) {
      const err: any = new Error(`Import session '${sessionId}' not found`);
      err.status = 404;
      throw err;
    }
    if (importSess.status !== 'COMMITTED') {
      const err: any = new Error(`Only COMMITTED import sessions can be rolled back (current: ${importSess.status}).`);
      err.status = 409;
      throw err;
    }

    const ledger = importSess.createdEntityLedger || {
      departmentIds: [],
      programIds: [],
      cohortIds: [],
      venueTypeIds: [],
      venueIds: [],
      educatorIds: [],
      courseIds: [],
      offeringIds: [],
    };

    // Guard against downstream post-commit dependencies referencing created entities
    const otherTimetableFilter: any = {
      ...(ledger.timetableId ? { _id: { $ne: new Types.ObjectId(ledger.timetableId) } } : {}),
      $or: [
        ...(ledger.cohortIds?.length ? [{ 'sessions.cohortId': { $in: ledger.cohortIds } }] : []),
        ...(ledger.educatorIds?.length ? [{ 'sessions.educatorId': { $in: ledger.educatorIds } }] : []),
        ...(ledger.venueIds?.length ? [{ 'sessions.venueId': { $in: ledger.venueIds } }] : []),
      ],
    };

    if (otherTimetableFilter.$or.length > 0) {
      const dependentTimetable = await Timetable.findOne(otherTimetableFilter).lean();
      if (dependentTimetable) {
        const err: any = new Error(
          `Cannot undo import because another timetable ("${dependentTimetable.academicYear || dependentTimetable._id}") now references entities created by this import.`
        );
        err.status = 409;
        throw err;
      }
    }

    if (ledger.timetableId) {
      const hasExceptions = await CalendarDayException.exists({
        timetableId: new Types.ObjectId(ledger.timetableId),
      });
      if (hasExceptions) {
        const err: any = new Error(
          'Cannot undo import because calendar day exceptions were created against the imported timetable.'
        );
        err.status = 409;
        throw err;
      }
    }

    const deletedCounts: Record<string, number> = {};
    if (ledger.timetableId) {
      await TimetableSlot.deleteMany({ timetableId: new Types.ObjectId(ledger.timetableId) });
      const resTt = await Timetable.deleteOne({ _id: new Types.ObjectId(ledger.timetableId) });
      deletedCounts.timetables = resTt.deletedCount || 0;
    }
    if (ledger.offeringIds?.length) {
      const r = await CourseOffering.deleteMany({ _id: { $in: ledger.offeringIds } });
      deletedCounts.offerings = r.deletedCount || 0;
    }
    if (ledger.courseIds?.length) {
      const r = await Course.deleteMany({ _id: { $in: ledger.courseIds } });
      deletedCounts.courses = r.deletedCount || 0;
    }
    if (ledger.educatorIds?.length) {
      const r = await Educator.deleteMany({ _id: { $in: ledger.educatorIds } });
      deletedCounts.educators = r.deletedCount || 0;
    }
    if (ledger.venueIds?.length) {
      const r = await Venue.deleteMany({ _id: { $in: ledger.venueIds } });
      deletedCounts.venues = r.deletedCount || 0;
    }
    if (ledger.venueTypeIds?.length) {
      const r = await VenueType.deleteMany({ _id: { $in: ledger.venueTypeIds } });
      deletedCounts.venueTypes = r.deletedCount || 0;
    }
    if (ledger.cohortIds?.length) {
      const r = await Cohort.deleteMany({ _id: { $in: ledger.cohortIds } });
      deletedCounts.cohorts = r.deletedCount || 0;
    }
    if (ledger.programIds?.length) {
      const r = await Program.deleteMany({ _id: { $in: ledger.programIds } });
      deletedCounts.programs = r.deletedCount || 0;
    }
    if (ledger.departmentIds?.length) {
      const r = await Department.deleteMany({ _id: { $in: ledger.departmentIds } });
      deletedCounts.departments = r.deletedCount || 0;
    }

    if (importSess.previousInstitutionSnapshot) {
      const snap = importSess.previousInstitutionSnapshot;
      await Institution.updateOne(
        { _id: new Types.ObjectId(institutionId) },
        {
          $set: {
            ...(snap.timeConfig ? { timeConfig: snap.timeConfig } : {}),
            ...(snap.workingWeekConfig ? { workingWeekConfig: snap.workingWeekConfig } : {}),
            ...(snap.academicYear ? { academicYear: snap.academicYear } : {}),
            ...(snap.term ? { term: snap.term } : {}),
            ...(snap.onboarding ? { onboarding: snap.onboarding } : {}),
          },
        }
      );
      if (
        Array.isArray(snap.archivedTimetableIds) &&
        snap.archivedTimetableIds.length > 0
      ) {
        await Timetable.updateMany(
          {
            _id: {
              $in: snap.archivedTimetableIds.map((tid: string) => new Types.ObjectId(tid)),
            },
            status: 'ARCHIVED',
          },
          { $set: { status: 'PUBLISHED' } }
        );
      }
    }

    importSess.status = 'ROLLED_BACK';
    importSess.committedTimetableId = undefined;
    await importSess.save();

    await invalidateTenantCalendarCache(institutionId);
    await recordAuditLog({
      institutionId,
      userId: actorUserId,
      action: 'IMPORT_ROLLED_BACK',
      resourceType: 'ImportSession',
      resourceId: importSess._id.toString(),
      diff: { deletedCounts },
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return { rolledBack: true, deletedCounts };
  });
}

export function buildTimetableCsvTemplate(): string {
  return [
    '\uFEFFCohort,Day,Period,Duration,Course,Educator,Venue,SessionType',
    'CSE-3A,Monday,09:00-10:00,1,CS301 - Algorithms,Dr. Asha Nair,LH-101,LECTURE',
    'CSE-3A,Monday,10:00-11:00,1,CS302 - Operating Systems,Prof. R. Verma,LH-101,LECTURE',
    'CSE-3A,Tuesday,09:00-10:00,2,CS391 - Algorithms Lab (Lab),Dr. Asha Nair,LAB-AI,PRACTICAL',
    'CSE-3B,Monday,09:00-10:00,1,CS302 - Operating Systems,Prof. R. Verma,LH-102,LECTURE',
    'CSE-3B,Wednesday,11:00-12:00,1,CS301 - Algorithms,Dr. Asha Nair,LH-102,LECTURE',
  ].join('\n');
}

export async function buildTimetableXlsxTemplate(): Promise<Buffer> {
  return buildXlsxBuffer(
    [
      {
        name: 'CSE-3A',
        rows: [
          ['Class: CSE-3A'],
          [
            'Day / Period',
            '09:00-10:00',
            '10:00-11:00',
            '11:00-12:00',
            '12:00-13:00 (Lunch)',
            '13:00-14:00',
            '14:00-15:00',
          ],
          [
            'Monday',
            'CS301\nDr. Asha Nair\nLH-101',
            'CS302\nProf. R. Verma\nLH-101',
            'CS303\nDr. K. Iyer\nLH-101',
            'LUNCH',
            'CS304\nProf. M. Sen\nLH-101',
            '',
          ],
          [
            'Tuesday',
            'CS391 (Lab)\nDr. Asha Nair\nLAB-AI',
            '',
            'CS301\nDr. Asha Nair\nLH-101',
            'LUNCH',
            'CS302\nProf. R. Verma\nLH-101',
            '',
          ],
        ],
        merges: ['B4:C4'],
        colWidths: Array(7).fill(22),
      },
      {
        name: 'Flat_List_Reference',
        rows: [
          ['Cohort', 'Day', 'Period', 'Duration', 'Course', 'Educator', 'Venue', 'SessionType'],
          ['CSE-3B', 'Monday', '09:00-10:00', 1, 'CS302 - Operating Systems', 'Prof. R. Verma', 'LH-102', 'LECTURE'],
          ['CSE-3B', 'Tuesday', '10:00-11:00', 2, 'CS392 - OS Lab', 'Prof. R. Verma', 'LAB-SYS', 'PRACTICAL'],
        ],
        colWidths: Array(8).fill(20),
      },
    ],
    { creator: 'Asquare (A²) Timetable OS' }
  );
}
