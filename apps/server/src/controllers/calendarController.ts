import type { Request, Response } from 'express';
import {
  AutoArrangeExamTimetableSchema,
  CreateAcademicYearSchema,
  CreateCalendarDayExceptionSchema,
  CreateCalendarEventSchema,
  CreateExamTimetableSchema,
  CreateTermSchema,
  ExamSessionEntrySchema,
  UpdateAcademicYearSchema,
  UpdateCalendarEventSchema,
  UpdateExamTimetableSchema,
  UpdateTermSchema,
  type EnvConfig,
} from '@chronosai/shared-types';
import { z } from 'zod';
import {
  AcademicYear,
  CalendarDayException,
  CalendarEvent,
  Cohort,
  ExamTimetable,
  Institution,
  Term,
  Timetable,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { recordAuditLog } from '../utils/auditLogger.js';
import { parseDateKeyToUtcDate } from '../utils/dateKeys.js';
import { invalidateTenantCalendarCache } from '../services/calendarCacheService.js';
import { isValidObjectId, resolveDateRange } from '../services/calendarProjectionService.js';
import { evaluateTeachingCompliance } from '../services/teachingComplianceService.js';
import {
  SUPPORTED_HOLIDAY_PACKS,
  previewHolidaySuggestions,
  type HolidayPackCode,
} from '../services/holidaySuggestionService.js';
import {
  commitCalendarEventsImport,
  previewCalendarEventsImport,
} from '../services/calendarImportService.js';
import {
  autoArrangeExamTimetable,
  publishExamTimetable,
  removeExamTimetableWithSync,
  validateExamEntries,
} from '../services/examTimetableService.js';
import {
  buildExamTimetablePdf,
  buildExamTimetableXlsx,
  buildYearCalendarIcs,
  buildYearCalendarPdf,
  buildYearCalendarXlsx,
} from '../services/calendarExportService.js';
import { generateTeacherIcsByToken } from '../services/teacherIcsService.js';
import { recalculateLeavesForCalendarChange } from '../services/leaveRecalculationService.js';

function problem(
  res: Response,
  status: number,
  title: string,
  detail: string,
  extra?: Record<string, unknown>
) {
  return res.status(status).json({
    type: `https://chronosai.dev/problems/${status}`,
    title,
    status,
    detail,
    ...extra,
  });
}

function getTenantContext(req: Request) {
  const user = req.user;
  if (!user) throw new Error('Authentication required');
  return user;
}

function paramId(req: Request, key = 'id'): string {
  const val = req.params[key];
  return Array.isArray(val) ? val[0] : (val || '');
}

const BulkImportCommitSchema = z.object({
  academicYearId: z.string().optional(),
  termId: z.string().optional(),
  source: z.enum(['IMPORT', 'SUGGESTED']).default('IMPORT'),
  skipDuplicates: z.boolean().default(true),
  items: z
    .array(
      z.object({
        title: z.string().trim().min(2).max(140),
        type: z.enum([
          'HOLIDAY',
          'RESTRICTED_HOLIDAY',
          'EXAM',
          'VACATION',
          'INSTITUTE_EVENT',
          'WORKING_DAY_OVERRIDE',
          'COMPENSATORY_DAY',
        ]),
        startDateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        scope: z.enum(['INSTITUTE', 'DEPARTMENT', 'ACADEMIC_YEAR', 'COHORT']).default('INSTITUTE'),
        scopeIds: z.array(z.string()).default([]),
        affectsTeaching: z.boolean().optional(),
        description: z.string().max(500).optional(),
        isLunarTentative: z.boolean().default(false),
      })
    )
    .min(1),
});

const BulkEventBatchSchema = z.object({
  action: z.enum(['CONFIRM', 'DELETE']),
  eventIds: z.array(z.string().min(1)).min(1),
});

const ValidateExamPayloadSchema = z.object({
  academicYearId: z.string().min(1),
  startDateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  entries: z.array(ExamSessionEntrySchema),
});

export function createCalendarController(config: EnvConfig) {
  const redisUrl = config.REDIS_URL;

  return {
    // ---------------- Academic Years ----------------
    async listAcademicYears(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      return TenantContext.run(institutionId, async () => {
        const years = await AcademicYear.find({ institutionId }).sort({ startDateKey: -1 }).lean();
        return res.json({ data: years });
      });
    },

    async createAcademicYear(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const parsed = CreateAcademicYearSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid AcademicYear payload', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const existingName = await AcademicYear.findOne({ institutionId, name: parsed.data.name }).lean();
        if (existingName) {
          return problem(res, 409, 'Duplicate Academic Year', `Academic year "${parsed.data.name}" already exists`);
        }

        if (parsed.data.status === 'ACTIVE') {
          await AcademicYear.updateMany(
            { institutionId, status: 'ACTIVE' },
            { $set: { status: 'ARCHIVED' } }
          );
        }

        const created = await AcademicYear.create({
          institutionId,
          ...parsed.data,
          startDate: parseDateKeyToUtcDate(parsed.data.startDateKey),
          endDate: parseDateKeyToUtcDate(parsed.data.endDateKey),
        });

        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recordAuditLog({
          institutionId,
          userId,
          action: 'ACADEMIC_YEAR_SAVED',
          resourceType: 'AcademicYear',
          resourceId: created._id.toString(),
          diff: { name: created.name, status: created.status },
          req,
        });

        return res.status(201).json({ data: created });
      });
    },

    async updateAcademicYear(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) {
        return problem(res, 400, 'Invalid ID', 'Invalid AcademicYear ID');
      }
      const parsed = UpdateAcademicYearSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid update payload', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const doc = await AcademicYear.findOne({ _id: id, institutionId });
        if (!doc) return problem(res, 404, 'Not Found', 'Academic year not found');

        const nextStart = parsed.data.startDateKey || doc.startDateKey;
        const nextEnd = parsed.data.endDateKey || doc.endDateKey;
        if (nextStart > nextEnd) {
          return problem(res, 400, 'Invalid Range', 'startDateKey must be on or before endDateKey');
        }

        if (parsed.data.status === 'ACTIVE' && doc.status !== 'ACTIVE') {
          await AcademicYear.updateMany(
            { institutionId, _id: { $ne: doc._id }, status: 'ACTIVE' },
            { $set: { status: 'ARCHIVED' } }
          );
        }

        Object.assign(doc, parsed.data);
        doc.startDate = parseDateKeyToUtcDate(doc.startDateKey);
        doc.endDate = parseDateKeyToUtcDate(doc.endDateKey);
        await doc.save();

        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recordAuditLog({
          institutionId,
          userId,
          action: 'ACADEMIC_YEAR_SAVED',
          resourceType: 'AcademicYear',
          resourceId: doc._id.toString(),
          diff: { name: doc.name, status: doc.status },
          req,
        });

        return res.json({ data: doc });
      });
    },

    async activateAcademicYear(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) {
        return problem(res, 400, 'Invalid ID', 'Invalid AcademicYear ID');
      }

      return TenantContext.run(institutionId, async () => {
        const target = await AcademicYear.findOne({ _id: id, institutionId });
        if (!target) return problem(res, 404, 'Not Found', 'Academic year not found');

        await AcademicYear.updateMany(
          { institutionId, _id: { $ne: target._id }, status: 'ACTIVE' },
          { $set: { status: 'ARCHIVED' } }
        );
        target.status = 'ACTIVE';
        await target.save();

        await Institution.updateOne({ _id: institutionId }, { $set: { academicYear: target.name } });
        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recordAuditLog({
          institutionId,
          userId,
          action: 'ACADEMIC_YEAR_SAVED',
          resourceType: 'AcademicYear',
          resourceId: target._id.toString(),
          diff: { name: target.name },
          req,
        });

        return res.json({ data: target });
      });
    },

    async deleteAcademicYear(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid AcademicYear ID');

      return TenantContext.run(institutionId, async () => {
        const doc = await AcademicYear.findOne({ _id: id, institutionId });
        if (!doc) return problem(res, 404, 'Not Found', 'Academic year not found');
        if (doc.status === 'ACTIVE') {
          return problem(
            res,
            409,
            'Active Year Protected',
            'Activate another academic year before deleting the current active academic year'
          );
        }

        await Promise.all([
          Term.deleteMany({ institutionId, academicYearId: doc._id }),
          CalendarEvent.deleteMany({ institutionId, academicYearId: doc._id }),
          CalendarDayException.deleteMany({ institutionId, academicYearId: doc._id }),
          AcademicYear.deleteOne({ _id: doc._id, institutionId }),
        ]);
        await invalidateTenantCalendarCache(institutionId, redisUrl);
        return res.json({ deleted: true });
      });
    },

    // ---------------- Terms ----------------
    async listTerms(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const { academicYearId } = req.query;
      return TenantContext.run(institutionId, async () => {
        const filter: Record<string, unknown> = { institutionId };
        if (typeof academicYearId === 'string' && isValidObjectId(academicYearId)) {
          filter.academicYearId = academicYearId;
        }
        const terms = await Term.find(filter).sort({ startDateKey: 1 }).lean();
        return res.json({ data: terms });
      });
    },

    async createTerm(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const parsed = CreateTermSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid term payload', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const yearDoc = await AcademicYear.findOne({
          _id: parsed.data.academicYearId,
          institutionId,
        }).lean();
        if (!yearDoc) {
          return problem(res, 404, 'Academic Year Missing', 'Target academicYearId does not exist');
        }

        if (
          parsed.data.startDateKey < yearDoc.startDateKey ||
          parsed.data.endDateKey > yearDoc.endDateKey
        ) {
          return problem(
            res,
            400,
            'Term Outside Academic Year',
            `Term (${parsed.data.startDateKey}..${parsed.data.endDateKey}) must stay inside Academic Year (${yearDoc.startDateKey}..${yearDoc.endDateKey})`
          );
        }

        // Prevent overlapping terms within the same Academic Year
        const overlap = await Term.findOne({
          institutionId,
          academicYearId: parsed.data.academicYearId,
          startDateKey: { $lte: parsed.data.endDateKey },
          endDateKey: { $gte: parsed.data.startDateKey },
        }).lean();
        if (overlap) {
          return problem(
            res,
            409,
            'Overlapping Term',
            `Dates overlap with existing term "${overlap.name}" (${overlap.startDateKey} to ${overlap.endDateKey})`
          );
        }

        const created = await Term.create({
          institutionId,
          ...parsed.data,
          startDate: parseDateKeyToUtcDate(parsed.data.startDateKey),
          endDate: parseDateKeyToUtcDate(parsed.data.endDateKey),
        });

        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recordAuditLog({
          institutionId,
          userId,
          action: 'ACADEMIC_YEAR_SAVED',
          resourceType: 'Term',
          resourceId: created._id.toString(),
          diff: { name: created.name, code: created.code },
          req,
        });

        return res.status(201).json({ data: created });
      });
    },

    async updateTerm(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid Term ID');

      const parsed = UpdateTermSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid term update', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const doc = await Term.findOne({ _id: id, institutionId });
        if (!doc) return problem(res, 404, 'Not Found', 'Term not found');

        const nextStart = parsed.data.startDateKey || doc.startDateKey;
        const nextEnd = parsed.data.endDateKey || doc.endDateKey;
        if (nextStart > nextEnd) {
          return problem(res, 400, 'Invalid Range', 'Term startDateKey must be on or before endDateKey');
        }

        const overlap = await Term.findOne({
          institutionId,
          academicYearId: parsed.data.academicYearId || doc.academicYearId,
          _id: { $ne: doc._id },
          startDateKey: { $lte: nextEnd },
          endDateKey: { $gte: nextStart },
        }).lean();
        if (overlap) {
          return problem(
            res,
            409,
            'Overlapping Term',
            `Dates overlap with term "${overlap.name}" (${overlap.startDateKey}..${overlap.endDateKey})`
          );
        }

        Object.assign(doc, parsed.data);
        doc.startDate = parseDateKeyToUtcDate(doc.startDateKey);
        doc.endDate = parseDateKeyToUtcDate(doc.endDateKey);
        await doc.save();

        await invalidateTenantCalendarCache(institutionId, redisUrl);
        return res.json({ data: doc });
      });
    },

    async deleteTerm(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid Term ID');

      return TenantContext.run(institutionId, async () => {
        const deleted = await Term.findOneAndDelete({ _id: id, institutionId });
        if (!deleted) return problem(res, 404, 'Not Found', 'Term not found');
        await CalendarEvent.updateMany({ institutionId, termId: deleted._id }, { $unset: { termId: 1 } });
        await invalidateTenantCalendarCache(institutionId, redisUrl);
        return res.json({ deleted: true });
      });
    },

    // ---------------- Calendar Events ----------------
    async listEvents(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const { academicYearId, termId, type, scope, from, to, confirmationStatus } = req.query;

      return TenantContext.run(institutionId, async () => {
        const filter: Record<string, unknown> = { institutionId };
        if (typeof academicYearId === 'string' && isValidObjectId(academicYearId)) {
          filter.academicYearId = academicYearId;
        }
        if (typeof termId === 'string' && isValidObjectId(termId)) filter.termId = termId;
        if (typeof type === 'string' && type) filter.type = type;
        if (typeof scope === 'string' && scope) filter.scope = scope;
        if (typeof confirmationStatus === 'string' && confirmationStatus) {
          filter.confirmationStatus = confirmationStatus;
        }
        if (typeof from === 'string' && typeof to === 'string') {
          filter.startDateKey = { $lte: to };
          filter.endDateKey = { $gte: from };
        }
        const events = await CalendarEvent.find(filter).sort({ startDateKey: 1, title: 1 }).lean();
        return res.json({ data: events });
      });
    },

    async createEvent(req: Request, res: Response) {
      const user = getTenantContext(req);
      const { institutionId, userId } = user;
      const parsed = CreateCalendarEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid calendar event payload', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const yearExists = await AcademicYear.exists({
          _id: parsed.data.academicYearId,
          institutionId,
        });
        if (!yearExists) {
          return problem(res, 404, 'Academic Year Missing', 'Target academicYearId does not exist');
        }

        let scope = parsed.data.scope;
        let scopeIds = parsed.data.scopeIds || [];

        // HOD department scoping enforcement
        if (user.role === 'HOD' && user.departmentId) {
          if (scope === 'INSTITUTE' || scope === 'ACADEMIC_YEAR') {
            scope = 'DEPARTMENT';
            scopeIds = [user.departmentId];
          } else if (scope === 'COHORT' && scopeIds.length > 0) {
            const ownedCount = await Cohort.countDocuments({
              institutionId,
              _id: { $in: scopeIds },
              departmentId: user.departmentId,
            });
            if (ownedCount !== scopeIds.length) {
              return problem(res, 403, 'Department Scope Error', 'HOD cannot create events for cohorts outside their department');
            }
          }
        }

        const affectsTeaching =
          parsed.data.affectsTeaching ??
          !(parsed.data.type === 'RESTRICTED_HOLIDAY' || parsed.data.type === 'INSTITUTE_EVENT');

        const created = await CalendarEvent.create({
          institutionId,
          ...parsed.data,
          scope,
          scopeIds,
          affectsTeaching,
          startDate: parseDateKeyToUtcDate(parsed.data.startDateKey),
          endDate: parseDateKeyToUtcDate(parsed.data.endDateKey),
          createdBy: userId,
        });

        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recalculateLeavesForCalendarChange({
          institutionId,
          fromDateKey: created.startDateKey,
          toDateKey: created.endDateKey,
          actorUserId: userId,
          config,
          reason: `Calendar event '${created.title}' (${created.type}) added`,
        });
        await recordAuditLog({
          institutionId,
          userId,
          action: 'CALENDAR_EVENT_CHANGED',
          resourceType: 'CalendarEvent',
          resourceId: created._id.toString(),
          diff: { title: created.title, type: created.type, startDateKey: created.startDateKey },
          req,
        });

        return res.status(201).json({ data: created });
      });
    },

    async updateEvent(req: Request, res: Response) {
      const user = getTenantContext(req);
      const { institutionId, userId } = user;
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid Event ID');

      const parsed = UpdateCalendarEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid event update', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const doc = await CalendarEvent.findOne({ _id: id, institutionId });
        if (!doc) return problem(res, 404, 'Not Found', 'Calendar event not found');

        if (
          user.role === 'HOD' &&
          user.departmentId &&
          doc.scope === 'INSTITUTE'
        ) {
          return problem(res, 403, 'Forbidden', 'HOD cannot modify institute-wide calendar events');
        }

        const nextStart = parsed.data.startDateKey || doc.startDateKey;
        const nextEnd = parsed.data.endDateKey || doc.endDateKey;
        if (nextStart > nextEnd) {
          return problem(res, 400, 'Invalid Range', 'Event startDateKey must be on or before endDateKey');
        }

        const prevStart = doc.startDateKey;
        const prevEnd = doc.endDateKey;
        Object.assign(doc, parsed.data);
        doc.startDate = parseDateKeyToUtcDate(doc.startDateKey);
        doc.endDate = parseDateKeyToUtcDate(doc.endDateKey);
        await doc.save();

        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recalculateLeavesForCalendarChange({
          institutionId,
          fromDateKey: prevStart < doc.startDateKey ? prevStart : doc.startDateKey,
          toDateKey: prevEnd > doc.endDateKey ? prevEnd : doc.endDateKey,
          actorUserId: userId,
          config,
          reason: `Calendar event '${doc.title}' (${doc.type}) updated`,
        });
        await recordAuditLog({
          institutionId,
          userId,
          action: 'CALENDAR_EVENT_CHANGED',
          resourceType: 'CalendarEvent',
          resourceId: doc._id.toString(),
          diff: { title: doc.title, type: doc.type },
          req,
        });

        return res.json({ data: doc });
      });
    },

    async deleteEvent(req: Request, res: Response) {
      const user = getTenantContext(req);
      const { institutionId, userId } = user;
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid Event ID');

      return TenantContext.run(institutionId, async () => {
        const doc = await CalendarEvent.findOne({ _id: id, institutionId });
        if (!doc) return problem(res, 404, 'Not Found', 'Calendar event not found');
        if (user.role === 'HOD' && doc.scope === 'INSTITUTE') {
          return problem(res, 403, 'Forbidden', 'HOD cannot delete institute-wide calendar events');
        }

        await CalendarEvent.deleteOne({ _id: doc._id, institutionId });
        await ExamTimetable.updateMany(
          { institutionId, calendarEventId: doc._id },
          { $unset: { calendarEventId: 1 } }
        );
        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recalculateLeavesForCalendarChange({
          institutionId,
          fromDateKey: doc.startDateKey,
          toDateKey: doc.endDateKey,
          actorUserId: userId,
          config,
          reason: `Calendar event '${doc.title}' (${doc.type}) removed`,
        });
        await recordAuditLog({
          institutionId,
          userId,
          action: 'CALENDAR_EVENT_CHANGED',
          resourceType: 'CalendarEvent',
          resourceId: doc._id.toString(),
          diff: { title: doc.title },
          req,
        });

        return res.json({ deleted: true });
      });
    },

    async batchActionEvents(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const parsed = BulkEventBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid batch payload');
      }
      const validIds = parsed.data.eventIds.filter((id) => isValidObjectId(id));
      if (validIds.length === 0) {
        return problem(res, 400, 'Invalid IDs', 'No valid eventIds supplied');
      }

      return TenantContext.run(institutionId, async () => {
        if (parsed.data.action === 'CONFIRM') {
          const r = await CalendarEvent.updateMany(
            { institutionId, _id: { $in: validIds } },
            { $set: { confirmationStatus: 'CONFIRMED' } }
          );
          await invalidateTenantCalendarCache(institutionId, redisUrl);
          return res.json({ modifiedCount: r.modifiedCount });
        }
        const toDelete = await CalendarEvent.find({ institutionId, _id: { $in: validIds } })
          .select('startDateKey endDateKey')
          .lean();
        const r = await CalendarEvent.deleteMany({ institutionId, _id: { $in: validIds } });
        await invalidateTenantCalendarCache(institutionId, redisUrl);
        if (toDelete.length > 0) {
          let minK = toDelete[0].startDateKey;
          let maxK = toDelete[0].endDateKey;
          for (const ev of toDelete) {
            if (ev.startDateKey < minK) minK = ev.startDateKey;
            if (ev.endDateKey > maxK) maxK = ev.endDateKey;
          }
          await recalculateLeavesForCalendarChange({
            institutionId,
            fromDateKey: minK,
            toDateKey: maxK,
            config,
            reason: 'Batch calendar events deleted',
          });
        }
        return res.json({ deletedCount: r.deletedCount });
      });
    },

    // ---------------- Bulk Import & Holiday Suggestions ----------------
    async previewEventsImport(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        return problem(res, 400, 'Missing File', 'Upload a non-empty .csv, .xlsx, or .ics calendar file');
      }

      const preview = await previewCalendarEventsImport(institutionId, req.file);
      return res.json({ data: preview });
    },

    async commitEventsImport(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const parsed = BulkImportCommitSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid import commit payload', {
          errors: parsed.error.issues,
        });
      }

      const result = await commitCalendarEventsImport(institutionId, userId, {
        ...parsed.data,
        redisUrl,
      });
      if (result.insertedCount > 0 && parsed.data.items.length > 0) {
        let minK = parsed.data.items[0].startDateKey;
        let maxK = parsed.data.items[0].endDateKey;
        for (const it of parsed.data.items) {
          if (it.startDateKey < minK) minK = it.startDateKey;
          if (it.endDateKey > maxK) maxK = it.endDateKey;
        }
        await recalculateLeavesForCalendarChange({
          institutionId,
          fromDateKey: minK,
          toDateKey: maxK,
          actorUserId: userId,
          config,
          reason: `Calendar import added ${result.insertedCount} event(s)`,
        });
      }
      await recordAuditLog({
        institutionId,
        userId,
        action: 'CALENDAR_IMPORTED',
        resourceType: 'CalendarEvent',
        diff: result,
        req,
      });

      return res.status(201).json({ data: result });
    },

    async listHolidayPacks(_req: Request, res: Response) {
      return res.json({ data: SUPPORTED_HOLIDAY_PACKS });
    },

    async previewSuggestedHolidays(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const packCode = String(req.query.packCode || 'IN_NATIONAL') as HolidayPackCode;
      const startDateKey = String(req.query.startDateKey || `${new Date().getUTCFullYear()}-01-01`);
      const endDateKey = String(req.query.endDateKey || `${new Date().getUTCFullYear()}-12-31`);

      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDateKey) || !/^\d{4}-\d{2}-\d{2}$/.test(endDateKey)) {
        return problem(res, 400, 'Invalid Dates', 'startDateKey and endDateKey must be YYYY-MM-DD');
      }

      const result = await previewHolidaySuggestions(institutionId, {
        packCode,
        startDateKey,
        endDateKey,
      });
      return res.json({ data: result });
    },

    // ---------------- Range Projection & Teaching Compliance ----------------
    async getRangeProjection(req: Request, res: Response) {
      const user = getTenantContext(req);
      const { from, to, academicYearId, termId, timetableId, cohortId, educatorId, venueId, departmentId, includeSessions } =
        req.query;

      const today = new Date().toISOString().slice(0, 10);
      const fromKey = typeof from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : `${today.slice(0, 4)}-01-01`;
      const toKey = typeof to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : `${today.slice(0, 4)}-12-31`;

      if (fromKey > toKey) {
        return problem(res, 400, 'Invalid Range', '`from` must be on or before `to`');
      }

      if (user.role === 'TEACHER' && !user.educatorId) {
        return problem(res, 403, 'Forbidden', 'Teacher account has no linked educator profile');
      }
      const forcedEducatorId =
        user.role === 'TEACHER' ? user.educatorId : typeof educatorId === 'string' ? educatorId : undefined;

      const projection = await resolveDateRange(user.institutionId, {
        from: fromKey,
        to: toKey,
        academicYearId: typeof academicYearId === 'string' ? academicYearId : undefined,
        termId: typeof termId === 'string' ? termId : undefined,
        timetableId: typeof timetableId === 'string' ? timetableId : undefined,
        cohortId: typeof cohortId === 'string' ? cohortId : undefined,
        educatorId: forcedEducatorId,
        venueId: typeof venueId === 'string' ? venueId : undefined,
        departmentId: typeof departmentId === 'string' ? departmentId : undefined,
        includeSessions: includeSessions !== 'false',
        redisUrl,
      });

      return res.json({ data: projection });
    },

    async getTeachingSummary(req: Request, res: Response) {
      const user = getTenantContext(req);
      if (user.role === 'TEACHER' && !user.educatorId) {
        return problem(res, 403, 'Forbidden', 'Teacher account has no linked educator profile');
      }
      const { academicYearId, termId, timetableId, from, to, cohortId, educatorId, departmentId } = req.query;

      const report = await evaluateTeachingCompliance(user.institutionId, {
        academicYearId: typeof academicYearId === 'string' ? academicYearId : undefined,
        termId: typeof termId === 'string' ? termId : undefined,
        timetableId: typeof timetableId === 'string' ? timetableId : undefined,
        from: typeof from === 'string' ? from : undefined,
        to: typeof to === 'string' ? to : undefined,
        cohortId: typeof cohortId === 'string' ? cohortId : undefined,
        educatorId:
          user.role === 'TEACHER'
            ? user.educatorId
            : typeof educatorId === 'string'
              ? educatorId
              : undefined,
        departmentId: typeof departmentId === 'string' ? departmentId : undefined,
        redisUrl,
      });

      return res.json({ data: report });
    },

    // ---------------- Day Exceptions ----------------
    async listDayExceptions(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const { from, to, timetableId } = req.query;
      return TenantContext.run(institutionId, async () => {
        const filter: Record<string, unknown> = { institutionId };
        if (typeof timetableId === 'string' && isValidObjectId(timetableId)) {
          filter.timetableId = timetableId;
        }
        if (typeof from === 'string' && typeof to === 'string') {
          filter.dateKey = { $gte: from, $lte: to };
        }
        const docs = await CalendarDayException.find(filter).sort({ dateKey: 1 }).lean();
        return res.json({ data: docs });
      });
    },

    async createDayException(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const parsed = CreateCalendarDayExceptionSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid exception payload', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const ttExists = await Timetable.exists({ _id: parsed.data.timetableId, institutionId });
        if (!ttExists) {
          return problem(res, 404, 'Timetable Not Found', 'Target timetableId does not exist');
        }

        const created = await CalendarDayException.create({
          institutionId,
          ...parsed.data,
          date: parseDateKeyToUtcDate(parsed.data.dateKey),
          createdBy: userId,
        });

        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recalculateLeavesForCalendarChange({
          institutionId,
          fromDateKey: created.dateKey,
          toDateKey: created.dateKey,
          actorUserId: userId,
          config,
          reason: `Calendar day exception (${created.action}) created on ${created.dateKey}`,
        });
        await recordAuditLog({
          institutionId,
          userId,
          action: 'CALENDAR_EVENT_CHANGED',
          resourceType: 'CalendarDayException',
          resourceId: created._id.toString(),
          diff: { dateKey: created.dateKey, action: created.action },
          req,
        });

        return res.status(201).json({ data: created });
      });
    },

    async deleteDayException(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid exception ID');

      return TenantContext.run(institutionId, async () => {
        const deleted = await CalendarDayException.findOneAndDelete({ _id: id, institutionId });
        if (!deleted) return problem(res, 404, 'Not Found', 'Day exception not found');
        await invalidateTenantCalendarCache(institutionId, redisUrl);
        await recalculateLeavesForCalendarChange({
          institutionId,
          fromDateKey: deleted.dateKey,
          toDateKey: deleted.dateKey,
          config,
          reason: `Calendar day exception removed on ${deleted.dateKey}`,
        });
        return res.json({ deleted: true });
      });
    },

    // ---------------- Exam Timetables ----------------
    async listExamTimetables(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const { academicYearId } = req.query;
      return TenantContext.run(institutionId, async () => {
        const filter: Record<string, unknown> = { institutionId };
        if (typeof academicYearId === 'string' && isValidObjectId(academicYearId)) {
          filter.academicYearId = academicYearId;
        }
        const docs = await ExamTimetable.find(filter).sort({ startDateKey: -1 }).lean();
        return res.json({ data: docs });
      });
    },

    async getExamTimetable(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid ExamTimetable ID');

      return TenantContext.run(institutionId, async () => {
        const doc = await ExamTimetable.findOne({ _id: id, institutionId }).lean();
        if (!doc) return problem(res, 404, 'Not Found', 'Exam timetable not found');
        return res.json({ data: doc });
      });
    },

    async createExamTimetable(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const parsed = CreateExamTimetableSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid exam timetable payload', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const yearExists = await AcademicYear.exists({ _id: parsed.data.academicYearId, institutionId });
        if (!yearExists) return problem(res, 404, 'Academic Year Missing', 'Target academicYearId not found');

        const validation = await validateExamEntries(institutionId, {
          academicYearId: parsed.data.academicYearId,
          startDateKey: parsed.data.startDateKey,
          endDateKey: parsed.data.endDateKey,
          entries: parsed.data.entries,
          redisUrl,
        });

        const created = await ExamTimetable.create({
          institutionId,
          ...parsed.data,
          startDate: parseDateKeyToUtcDate(parsed.data.startDateKey),
          endDate: parseDateKeyToUtcDate(parsed.data.endDateKey),
          status: 'DRAFT',
          createdBy: userId,
        });

        await recordAuditLog({
          institutionId,
          userId,
          action: 'EXAM_TIMETABLE_SAVED',
          resourceType: 'ExamTimetable',
          resourceId: created._id.toString(),
          diff: { name: created.name, examType: created.examType },
          req,
        });

        return res.status(201).json({ data: created, validation });
      });
    },

    async updateExamTimetable(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid ExamTimetable ID');

      const parsed = UpdateExamTimetableSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid exam update payload', {
          errors: parsed.error.issues,
        });
      }

      return TenantContext.run(institutionId, async () => {
        const doc = await ExamTimetable.findOne({ _id: id, institutionId });
        if (!doc) return problem(res, 404, 'Not Found', 'Exam timetable not found');

        const nextStart = parsed.data.startDateKey || doc.startDateKey;
        const nextEnd = parsed.data.endDateKey || doc.endDateKey;
        if (nextStart > nextEnd) {
          return problem(res, 400, 'Invalid Range', 'Exam startDateKey must be on or before endDateKey');
        }

        Object.assign(doc, parsed.data);
        doc.startDate = parseDateKeyToUtcDate(doc.startDateKey);
        doc.endDate = parseDateKeyToUtcDate(doc.endDateKey);
        await doc.save();

        // Keep published EXAM calendar event synced if already published
        if (doc.status === 'PUBLISHED' && doc.calendarEventId) {
          await CalendarEvent.updateOne(
            { _id: doc.calendarEventId, institutionId },
            {
              $set: {
                title: `${doc.name} (${doc.examType})`,
                startDateKey: doc.startDateKey,
                endDateKey: doc.endDateKey,
                startDate: doc.startDate,
                endDate: doc.endDate,
                affectsTeaching: doc.suspendRegularClasses,
                scope: doc.scope,
                scopeIds: doc.scopeIds,
                overrideConfig: {
                  blackoutVenues: doc.blackoutVenues,
                  blackoutEducators: doc.blackoutEducators,
                },
              },
            }
          );
          await invalidateTenantCalendarCache(institutionId, redisUrl);
        }

        const validation = await validateExamEntries(institutionId, {
          academicYearId: doc.academicYearId.toString(),
          startDateKey: doc.startDateKey,
          endDateKey: doc.endDateKey,
          entries: (doc.entries || []).map((e) => ({
            dateKey: e.dateKey,
            startTime: e.startTime,
            endTime: e.endTime,
            shiftLabel: e.shiftLabel,
            courseId: e.courseId?.toString(),
            courseCode: e.courseCode,
            courseName: e.courseName,
            cohortIds: (e.cohortIds || []).map((x) => x.toString()),
            venueIds: (e.venueIds || []).map((x) => x.toString()),
            invigilatorIds: (e.invigilatorIds || []).map((x) => x.toString()),
            examType: e.examType,
            notes: e.notes,
          })),
          redisUrl,
        });

        return res.json({ data: doc, validation });
      });
    },

    async validateExamPayload(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const parsed = ValidateExamPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid validation payload', {
          errors: parsed.error.issues,
        });
      }

      const validation = await validateExamEntries(institutionId, {
        ...parsed.data,
        redisUrl,
      });
      return res.json({ data: validation });
    },

    async autoArrangeExam(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const parsed = AutoArrangeExamTimetableSchema.safeParse(req.body);
      if (!parsed.success) {
        return problem(res, 400, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid auto-arrange payload', {
          errors: parsed.error.issues,
        });
      }

      try {
        const result = await autoArrangeExamTimetable(institutionId, userId, parsed.data, redisUrl);
        await recordAuditLog({
          institutionId,
          userId,
          action: 'EXAM_TIMETABLE_SAVED',
          resourceType: 'ExamTimetable',
          resourceId: result.examTimetable._id.toString(),
          diff: { entriesCount: result.examTimetable.entries.length, unplaced: result.unplacedCourses.length },
          req,
        });
        return res.status(201).json({ data: result.examTimetable, validation: result.validation, unplacedCourses: result.unplacedCourses });
      } catch (err: any) {
        return problem(res, 400, 'Auto-Arrange Error', err.message || 'Could not auto-arrange exam timetable');
      }
    },

    async publishExam(req: Request, res: Response) {
      const { institutionId, userId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid ExamTimetable ID');

      try {
        const result = await publishExamTimetable(institutionId, id, userId, redisUrl);
        await recordAuditLog({
          institutionId,
          userId,
          action: 'EXAM_TIMETABLE_SAVED',
          resourceType: 'ExamTimetable',
          resourceId: id,
          diff: { calendarEventId: result.examTimetable.calendarEventId?.toString() },
          req,
        });
        return res.json({ data: result.examTimetable, validation: result.validation });
      } catch (err: any) {
        if (err.statusCode === 422) {
          return problem(res, 422, 'Exam Timetable Clashes Detected', err.message, {
            validation: err.validation,
          });
        }
        return problem(res, 404, 'Publish Error', err.message || 'Failed to publish exam timetable');
      }
    },

    async deleteExamTimetable(req: Request, res: Response) {
      const { institutionId } = getTenantContext(req);
      const id = paramId(req);
      if (!isValidObjectId(id)) return problem(res, 400, 'Invalid ID', 'Invalid ExamTimetable ID');

      const deleted = await removeExamTimetableWithSync(institutionId, id, redisUrl);
      if (!deleted) return problem(res, 404, 'Not Found', 'Exam timetable not found');
      return res.json({ deleted: true });
    },

    // ---------------- Calendar & Exam Exports ----------------
    async exportCalendarPdf(req: Request, res: Response) {
      const user = getTenantContext(req);
      const q = req.query;
      const { buffer, filename } = await buildYearCalendarPdf(user.institutionId, {
        from: typeof q.from === 'string' ? q.from : undefined,
        to: typeof q.to === 'string' ? q.to : undefined,
        academicYearId: typeof q.academicYearId === 'string' ? q.academicYearId : undefined,
        termId: typeof q.termId === 'string' ? q.termId : undefined,
        timetableId: typeof q.timetableId === 'string' ? q.timetableId : undefined,
        cohortId: typeof q.cohortId === 'string' ? q.cohortId : undefined,
        educatorId:
          user.role === 'TEACHER' && user.educatorId
            ? user.educatorId
            : typeof q.educatorId === 'string'
              ? q.educatorId
              : undefined,
        departmentId: typeof q.departmentId === 'string' ? q.departmentId : undefined,
        redisUrl,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(buffer);
    },

    async exportCalendarXlsx(req: Request, res: Response) {
      const user = getTenantContext(req);
      const q = req.query;
      const { buffer, filename } = await buildYearCalendarXlsx(user.institutionId, {
        from: typeof q.from === 'string' ? q.from : undefined,
        to: typeof q.to === 'string' ? q.to : undefined,
        academicYearId: typeof q.academicYearId === 'string' ? q.academicYearId : undefined,
        termId: typeof q.termId === 'string' ? q.termId : undefined,
        timetableId: typeof q.timetableId === 'string' ? q.timetableId : undefined,
        cohortId: typeof q.cohortId === 'string' ? q.cohortId : undefined,
        educatorId:
          user.role === 'TEACHER' && user.educatorId
            ? user.educatorId
            : typeof q.educatorId === 'string'
              ? q.educatorId
              : undefined,
        departmentId: typeof q.departmentId === 'string' ? q.departmentId : undefined,
        redisUrl,
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(buffer);
    },

    async exportCalendarIcs(req: Request, res: Response) {
      const user = getTenantContext(req);
      const q = req.query;
      const { content, filename } = await buildYearCalendarIcs(user.institutionId, {
        from: typeof q.from === 'string' ? q.from : undefined,
        to: typeof q.to === 'string' ? q.to : undefined,
        academicYearId: typeof q.academicYearId === 'string' ? q.academicYearId : undefined,
        termId: typeof q.termId === 'string' ? q.termId : undefined,
        timetableId: typeof q.timetableId === 'string' ? q.timetableId : undefined,
        cohortId: typeof q.cohortId === 'string' ? q.cohortId : undefined,
        educatorId:
          user.role === 'TEACHER' && user.educatorId
            ? user.educatorId
            : typeof q.educatorId === 'string'
              ? q.educatorId
              : undefined,
        departmentId: typeof q.departmentId === 'string' ? q.departmentId : undefined,
        redisUrl,
      });
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(content);
    },

    async exportExamPdf(req: Request, res: Response) {
      const user = getTenantContext(req);
      const examTimetableId = String(req.query.examTimetableId || paramId(req) || '');
      if (!isValidObjectId(examTimetableId)) {
        return problem(res, 400, 'Invalid ID', 'Provide a valid examTimetableId query parameter');
      }
      const { buffer, filename } = await buildExamTimetablePdf(user.institutionId, examTimetableId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(buffer);
    },

    async exportExamXlsx(req: Request, res: Response) {
      const user = getTenantContext(req);
      const examTimetableId = String(req.query.examTimetableId || paramId(req) || '');
      if (!isValidObjectId(examTimetableId)) {
        return problem(res, 400, 'Invalid ID', 'Provide a valid examTimetableId query parameter');
      }
      const { buffer, filename } = await buildExamTimetableXlsx(user.institutionId, examTimetableId);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(buffer);
    },

    async getTeacherTokenIcsFeed(req: Request, res: Response) {
      const rawParam = String(req.params.tokenFile || '').trim();
      const rawToken = rawParam.endsWith('.ics') ? rawParam.slice(0, -4) : rawParam;
      const result = await generateTeacherIcsByToken(rawToken, redisUrl);
      if (!result) {
        return problem(res, 404, 'Feed Not Found', 'Calendar subscription token is invalid or revoked.');
      }
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=900');
      res.setHeader('Content-Disposition', 'inline; filename="chronosai-schedule.ics"');
      return res.send(result.ics);
    },
  };
}
