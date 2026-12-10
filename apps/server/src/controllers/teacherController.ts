import type { Request, Response } from 'express';
import {
  BulkTeacherProvisionRequestSchema,
  IcsTokenRotateRequestSchema,
  TeacherResetPasswordRequestSchema,
  cloneDefaultTimeConfig,
  computeSlotTimeWindow,
  getMinutesOfDayInTimeZone,
  getTodayDateKeyInTimeZone,
  type EnvConfig,
} from '@chronosai/shared-types';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  AcademicYear,
  Cohort,
  Course,
  Educator,
  ExamTimetable,
  Institution,
  LeaveBalance,
  LeavePolicyConfig,
  Notification,
  SubstitutionAssignment,
  Term,
  Timetable,
  Venue,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { getTenantCalendarCacheVersion } from '../services/calendarCacheService.js';
import { isValidObjectId, resolveDateRange } from '../services/calendarProjectionService.js';
import {
  ensureEducatorLeaveBalances,
  normalizeInstitutionLeaveSettings,
} from '../services/leavePolicyService.js';
import { evaluateTeachingCompliance } from '../services/teachingComplianceService.js';
import { generateSecureToken, hashToken } from '../utils/crypto.js';
import { recordAuditLog } from '../utils/auditLogger.js';
import {
  listTeacherAccounts,
  parseBulkTeachersSpreadsheetInMemory,
  provisionTeachersBulk,
  resetTeacherAccountPassword,
  updateTeacherAccountStatus,
} from '../services/teacherAccountService.js';

function problem(
  res: Response,
  status: number,
  title: string,
  detail: string,
  extra?: Record<string, unknown>
) {
  return res.status(status).json({
    type: `https://chronosai.internal/errors/${status}`,
    title,
    status,
    detail,
    ...extra,
  });
}

function paramVal(req: Request, key: string): string {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : (v || '');
}

const StatusPatchSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DISABLED']),
});

export function createTeacherController(config: EnvConfig) {
  const isProduction = config.NODE_ENV === 'production';
  const exposeDebugTokens =
    config.NODE_ENV === 'test' &&
    (config.EXPOSE_DEBUG_TOKENS === true || process.env.EXPOSE_DEBUG_TOKENS === 'true');

  // ==================== ADMIN / COORDINATOR / HOD MANAGEMENT ====================

  async function listAccounts(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const hodDeptId = user.role === 'HOD' ? user.departmentId : undefined;
    const requestedDept =
      typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;

    if (hodDeptId && requestedDept && requestedDept !== hodDeptId) {
      problem(
        res,
        403,
        'Department Scope Violation',
        'HOD can only list educators within their own department.'
      );
      return;
    }

    const accounts = await listTeacherAccounts(user.institutionId, hodDeptId || requestedDept);
    res.status(200).json({ educators: accounts });
  }

  async function provisionTeachers(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const parsed = BulkTeacherProvisionRequestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(
        res,
        422,
        'Teacher Provisioning Validation Failed',
        parsed.error.issues[0]?.message || 'Validation failed',
        { errors: parsed.error.issues }
      );
      return;
    }

    const hodDeptId = user.role === 'HOD' ? user.departmentId : undefined;
    const result = await provisionTeachersBulk(
      user.institutionId,
      user.userId,
      parsed.data.teachers,
      {
        skipAccounts: parsed.data.skipAccounts,
        departmentScopeId: hodDeptId,
        isProduction,
        exposeDebugTokens,
        enableDnsMxCheck: config.ENABLE_DNS_MX_CHECK,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      }
    );

    res.status(200).json(result);
  }

  async function uploadTeachersBulk(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!req.file) {
      problem(
        res,
        400,
        'Missing File',
        "Upload a .csv or .xlsx teacher roster file using multipart field 'file'."
      );
      return;
    }

    const dryRun = req.query.dryRun === 'true' || req.body?.dryRun === 'true';
    const skipAccounts = req.body?.skipAccounts === 'true' || req.body?.skipAccounts === true;
    const hodDeptId = user.role === 'HOD' ? user.departmentId : undefined;
    const defaultDeptId =
      typeof req.body?.defaultDepartmentId === 'string'
        ? req.body.defaultDepartmentId
        : hodDeptId;

    const entries = await parseBulkTeachersSpreadsheetInMemory(
      user.institutionId,
      req.file.buffer,
      req.file.originalname,
      defaultDeptId
    );

    if (dryRun) {
      // Preview ONLY safe fields without echoing passwords unnecessarily
      res.status(200).json({
        dryRun: true,
        count: entries.length,
        preview: entries.map((e) => ({
          employeeCode: e.employeeCode,
          name: e.name,
          departmentId: e.departmentId,
          email: e.email,
          accountMode: skipAccounts ? 'NONE' : e.accountMode,
          hasPassword: Boolean(e.password),
        })),
      });
      return;
    }

    const result = await provisionTeachersBulk(user.institutionId, user.userId, entries, {
      skipAccounts,
      departmentScopeId: hodDeptId,
      isProduction,
      exposeDebugTokens,
      enableDnsMxCheck: config.ENABLE_DNS_MX_CHECK,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.status(200).json(result);
  }

  async function resetPassword(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const educatorId = paramVal(req, 'educatorId');
    if (!isValidObjectId(educatorId)) {
      problem(res, 400, 'Invalid Educator ID', `'${educatorId}' is not a valid educator ID.`);
      return;
    }

    const parsed = TeacherResetPasswordRequestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(
        res,
        422,
        'Invalid Password Reset Request',
        parsed.error.issues[0]?.message || 'Validation failed',
        { errors: parsed.error.issues }
      );
      return;
    }

    const hodDeptId = user.role === 'HOD' ? user.departmentId : undefined;
    const credential = await resetTeacherAccountPassword(
      user.institutionId,
      user.userId,
      educatorId,
      parsed.data.mode,
      parsed.data.newPassword,
      {
        departmentScopeId: hodDeptId,
        isProduction,
        exposeDebugTokens,
        redisUrl: config.REDIS_URL,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      }
    );

    res.status(200).json({
      credential,
      message:
        parsed.data.mode === 'INVITE_LINK'
          ? 'Invite link issued for teacher to set their passphrase.'
          : 'Temporary password rotated. Teacher must update it on next login.',
    });
  }

  async function updateStatus(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const educatorId = paramVal(req, 'educatorId');
    if (!isValidObjectId(educatorId)) {
      problem(res, 400, 'Invalid Educator ID', `'${educatorId}' is not a valid educator ID.`);
      return;
    }

    const parsed = StatusPatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(
        res,
        422,
        'Invalid Status Update',
        parsed.error.issues[0]?.message || 'Validation failed'
      );
      return;
    }

    const hodDeptId = user.role === 'HOD' ? user.departmentId : undefined;
    const updated = await updateTeacherAccountStatus(
      user.institutionId,
      user.userId,
      educatorId,
      parsed.data.status,
      {
        departmentScopeId: hodDeptId,
        redisUrl: config.REDIS_URL,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      }
    );

    res.status(200).json({ educator: updated });
  }

  // ==================== TEACHER SELF-SERVICE READ-ONLY PORTAL ====================
  // CRITICAL: Every /teacher/me/* handler strictly pins educatorId from req.user.educatorId (JWT)
  // and ignores any ?educatorId query parameter to guarantee zero horizontal IDOR.

  async function loadTeacherContextSnapshot(institutionId: string, educatorId: string) {
    const instObjId = new Types.ObjectId(institutionId);
    const edObjId = new Types.ObjectId(educatorId);
    const rows = await Institution.aggregate([
      { $match: { _id: instObjId } },
      {
        $project: {
          name: 1,
          code: 1,
          slug: 1,
          logoUrl: 1,
          timezone: 1,
          academicYear: 1,
          term: 1,
          timeConfig: 1,
          workingWeekConfig: 1,
          leaveSettings: 1,
        },
      },
      {
        $lookup: {
          from: Educator.collection.name,
          pipeline: [
            { $match: { _id: edObjId, institutionId: instObjId } },
          ],
          as: '_educators',
        },
      },
      {
        $lookup: {
          from: AcademicYear.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId } },
            { $sort: { startDate: -1 } },
          ],
          as: '_academicYears',
        },
      },
      {
        $lookup: {
          from: Term.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId } },
            { $sort: { startDate: 1 } },
          ],
          as: '_terms',
        },
      },
      {
        $lookup: {
          from: LeavePolicyConfig.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId } },
            { $sort: { sortOrder: 1, code: 1 } },
          ],
          as: '_leavePolicies',
        },
      },
      {
        $lookup: {
          from: Timetable.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId } },
            { $sort: { publishedAt: -1, version: -1, createdAt: -1 } },
            { $limit: 5 },
          ],
          as: '_timetables',
        },
      },
      {
        $lookup: {
          from: Course.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId } },
            { $project: { code: 1, name: 1, departmentId: 1 } },
          ],
          as: '_courses',
        },
      },
      {
        $lookup: {
          from: Cohort.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId } },
            { $project: { code: 1, name: 1, departmentId: 1, headcount: 1 } },
          ],
          as: '_cohorts',
        },
      },
      {
        $lookup: {
          from: Venue.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId } },
            { $project: { code: 1, name: 1, building: 1, capacity: 1 } },
          ],
          as: '_venues',
        },
      },
      {
        $lookup: {
          from: LeaveBalance.collection.name,
          pipeline: [
            { $match: { institutionId: instObjId, educatorId: edObjId } },
          ],
          as: '_leaveBalances',
        },
      },
    ]);

    const doc = rows[0];
    if (!doc) return null;

    const educator = doc._educators?.[0] || null;
    const academicYears: any[] = doc._academicYears || [];
    const academicYearDoc =
      academicYears.find((y) => y.status === 'ACTIVE') || academicYears[0] || undefined;
    const allTerms: any[] = doc._terms || [];
    const terms = academicYearDoc
      ? allTerms.filter((t) => t.academicYearId?.toString() === academicYearDoc._id.toString())
      : allTerms;
    const activeTerm = terms.find((t) => t.status === 'ACTIVE') || terms[0];
    const timetables: any[] = doc._timetables || [];
    let timetableDoc: any = undefined;
    if (activeTerm?.activeTimetableId) {
      timetableDoc = timetables.find(
        (t) => t._id.toString() === activeTerm.activeTimetableId.toString()
      );
    } else {
      timetableDoc =
        timetables.find((t) => t.status === 'PUBLISHED') || timetables[0] || null;
    }

    const inst = {
      _id: doc._id,
      name: doc.name,
      code: doc.code,
      slug: doc.slug,
      logoUrl: doc.logoUrl,
      timezone: doc.timezone,
      academicYear: doc.academicYear,
      term: doc.term,
      timeConfig: doc.timeConfig,
      workingWeekConfig: doc.workingWeekConfig,
      leaveSettings: doc.leaveSettings,
    };

    return {
      inst,
      educator,
      academicYearDoc,
      terms,
      leavePolicies: (doc._leavePolicies || []) as any[],
      timetableDoc,
      latestPublished: timetables.find((t) => t.status === 'PUBLISHED') || null,
      courses: (doc._courses || []) as any[],
      cohorts: (doc._cohorts || []) as any[],
      venues: (doc._venues || []) as any[],
      leaveBalances: (doc._leaveBalances || []) as any[],
    };
  }

  async function getMyTimetable(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const selfEducatorId = user.educatorId;
    if (!selfEducatorId || !isValidObjectId(selfEducatorId)) {
      problem(
        res,
        403,
        'Educator Profile Not Linked',
        'No educator profile is associated with this teacher account.'
      );
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const defaultFrom = today;
    const defaultToDate = new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10);
    const fromKey =
      typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)
        ? req.query.from
        : defaultFrom;
    const toKey =
      typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)
        ? req.query.to
        : defaultToDate;

    if (fromKey > toKey) {
      problem(res, 400, 'Invalid Range', '`from` date must be on or before `to` date.');
      return;
    }

    const data = await TenantContext.run(user.institutionId, async () => {
      const [snapshot, calVer] = await Promise.all([
        loadTeacherContextSnapshot(user.institutionId, selfEducatorId),
        getTenantCalendarCacheVersion(user.institutionId, config.REDIS_URL),
      ]);

      if (!snapshot?.educator) return null;

      const { inst, educator, academicYearDoc, terms, timetableDoc, latestPublished, courses, cohorts, venues } =
        snapshot;

      const projection = await resolveDateRange(user.institutionId, {
        from: fromKey,
        to: toKey,
        educatorId: selfEducatorId,
        includeSessions: true,
        redisUrl: config.REDIS_URL,
        preloaded: {
          institution: inst,
          academicYearDoc,
          terms,
          timetableDoc,
          courses,
          cohorts,
          venues,
          educators: [educator],
        },
      });

      const courseMap = new Map(courses.map((c) => [c._id.toString(), c]));
      const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));
      const venueMap = new Map(venues.map((v) => [v._id.toString(), v]));

      const weeklySessions = (latestPublished?.sessions || [])
        .filter((s: any) => s.educatorId?.toString() === selfEducatorId)
        .map((s: any) => {
          const crs = courseMap.get(s.courseId?.toString());
          const coh = cohortMap.get(s.cohortId?.toString());
          const ven = venueMap.get(s.venueId?.toString());
          return {
            id: s._id?.toString(),
            day: s.day,
            slot: s.slot,
            duration: s.duration,
            sessionType: s.sessionType,
            courseId: s.courseId?.toString(),
            courseCode: crs?.code || '',
            courseName: crs?.name || '',
            cohortId: s.cohortId?.toString(),
            cohortCode: coh?.code || '',
            cohortName: coh?.name || '',
            venueId: s.venueId?.toString(),
            venueCode: ven?.code || '',
            venueName: ven?.name || '',
          };
        });

      return {
        calendarVersion: calVer,
        educator: {
          id: educator._id.toString(),
          employeeCode: educator.employeeCode,
          name: educator.name,
          email: educator.email,
          maxHoursPerDay: educator.maxHoursPerDay,
          maxHoursPerWeek: educator.maxHoursPerWeek,
        },
        institutionName: inst?.name || '',
        institutionCode: inst?.code || '',
        institutionLogoUrl: inst?.logoUrl || null,
        timezone: inst?.timezone || 'Asia/Kolkata',
        timeConfig: inst?.timeConfig,
        workingWeekConfig: inst?.workingWeekConfig,
        publishedTimetable: latestPublished
          ? {
              id: latestPublished._id.toString(),
              academicYear: latestPublished.academicYear,
              term: latestPublished.term,
              version: latestPublished.version,
              publishedAt: latestPublished.publishedAt,
            }
          : null,
        weeklySessions,
        projection,
      };
    });

    if (!data) {
      problem(res, 404, 'Educator Not Found', 'Linked educator profile no longer exists.');
      return;
    }

    res.status(200).json({ data });
  }

  async function getMyCalendar(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const selfEducatorId = user.educatorId;
    if (!selfEducatorId || !isValidObjectId(selfEducatorId)) {
      problem(
        res,
        403,
        'Educator Profile Not Linked',
        'No educator profile is associated with this teacher account.'
      );
      return;
    }

    const projection = await TenantContext.run(user.institutionId, async () => {
      const [activeYear, activeTerm] = await Promise.all([
        AcademicYear.findOne({ status: 'ACTIVE' }).lean(),
        Term.findOne({ status: 'ACTIVE' }).lean(),
      ]);

      const todayYear = new Date().getUTCFullYear();
      const fromKey =
        typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)
          ? req.query.from
          : activeTerm?.startDateKey || activeYear?.startDateKey || `${todayYear}-01-01`;
      const toKey =
        typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)
          ? req.query.to
          : activeTerm?.endDateKey || activeYear?.endDateKey || `${todayYear}-12-31`;

      return resolveDateRange(user.institutionId, {
        from: fromKey,
        to: toKey,
        academicYearId: activeYear?._id?.toString(),
        termId: activeTerm?._id?.toString(),
        educatorId: selfEducatorId,
        includeSessions: false,
        redisUrl: config.REDIS_URL,
      });
    });

    res.status(200).json({ data: projection });
  }

  async function getMyTeachingSummary(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const selfEducatorId = user.educatorId;
    if (!selfEducatorId || !isValidObjectId(selfEducatorId)) {
      problem(
        res,
        403,
        'Educator Profile Not Linked',
        'No educator profile is associated with this teacher account.'
      );
      return;
    }

    const summary = await TenantContext.run(user.institutionId, async () => {
      const [educator, report, examDocs, venues, approvedSubs, leaveBalanceInfo] = await Promise.all([
        Educator.findById(selfEducatorId).lean(),
        evaluateTeachingCompliance(user.institutionId, {
          educatorId: selfEducatorId,
          from: typeof req.query.from === 'string' ? req.query.from : undefined,
          to: typeof req.query.to === 'string' ? req.query.to : undefined,
          redisUrl: config.REDIS_URL,
        }),
        ExamTimetable.find({ status: 'PUBLISHED' }).lean(),
        Venue.find({}).select('code name').lean(),
        SubstitutionAssignment.find({
          substituteEducatorId: new Types.ObjectId(selfEducatorId),
          status: { $in: ['ASSIGNED', 'COMPLETED'] },
        })
          .select('dateKey sessionDuration')
          .lean(),
        ensureEducatorLeaveBalances(user.institutionId, selfEducatorId),
      ]);

      if (!educator) return null;

      const venueById = new Map(venues.map((v) => [v._id.toString(), `${v.code} (${v.name})`]));

      const invigilationDuties: Array<{
        examTitle: string;
        dateKey: string;
        startTime: string;
        endTime: string;
        courseCode?: string;
        courseName?: string;
        venueName?: string;
      }> = [];

      for (const ex of examDocs) {
        for (const entry of ex.entries || []) {
          if (
            Array.isArray(entry.invigilatorIds) &&
            entry.invigilatorIds.some((id: any) => id?.toString() === selfEducatorId)
          ) {
            const firstVenueId = entry.venueIds?.[0]?.toString();
            invigilationDuties.push({
              examTitle: ex.name,
              dateKey: entry.dateKey,
              startTime: entry.startTime,
              endTime: entry.endTime,
              courseCode: entry.courseCode,
              courseName: entry.courseName,
              venueName: firstVenueId ? venueById.get(firstVenueId) : undefined,
            });
          }
        }
      }

      const myWorkload = report.educators.find((e) => e.educatorId === selfEducatorId) || {
        educatorId: selfEducatorId,
        employeeCode: educator.employeeCode,
        educatorName: educator.name,
        projectedSessions: 0,
        projectedHours: 0,
        lostHours: 0,
        compensatoryHours: 0,
      };

      const rangeStart = report.range.from;
      const rangeEnd = report.range.to;
      const subsInRange = approvedSubs.filter((s) => s.dateKey >= rangeStart && s.dateKey <= rangeEnd);
      const substitutionHoursAdded = subsInRange.reduce((acc, s) => acc + (s.sessionDuration || 1), 0);

      return {
        educator: {
          id: educator._id.toString(),
          employeeCode: educator.employeeCode,
          name: educator.name,
          maxHoursPerDay: educator.maxHoursPerDay,
          maxHoursPerWeek: educator.maxHoursPerWeek,
        },
        range: report.range,
        academicYear: report.academicYear,
        term: report.term,
        dayCounts: report.dayCounts,
        workload: {
          ...myWorkload,
          substitutionHoursAdded,
          substitutionsServedCount: subsInRange.length,
        },
        invigilationDuties,
        leaveBalances: leaveBalanceInfo.balances,
      };
    });

    if (!summary) {
      problem(res, 404, 'Educator Not Found', 'Linked educator profile no longer exists.');
      return;
    }

    res.status(200).json({ data: summary });
  }

  async function getMyBootstrap(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const selfEducatorId = user.educatorId;
    if (!selfEducatorId || !isValidObjectId(selfEducatorId)) {
      problem(
        res,
        403,
        'Educator Profile Not Linked',
        'No educator profile is associated with this teacher account.'
      );
      return;
    }

    const calVer = await getTenantCalendarCacheVersion(user.institutionId, config.REDIS_URL);
    const etag = `W/"teacher-${user.institutionId}-${selfEducatorId}-v${calVer}"`;
    if (req.headers['if-none-match'] === etag && req.query.includeUnread !== 'true') {
      // Check unread notifications cleanly before returning 304 only if zero unread change? Actually include unread in ETag or let bootstrap return fresh fast digest:
    }

    const data = await TenantContext.run(user.institutionId, async () => {
      const [snapshot, unreadNotificationCount] = await Promise.all([
        loadTeacherContextSnapshot(user.institutionId, selfEducatorId),
        Notification.countDocuments({
          institutionId: new Types.ObjectId(user.institutionId),
          recipientUserId: new Types.ObjectId(user.userId),
          isRead: false,
        }),
      ]);

      if (!snapshot?.educator || !snapshot?.inst) return null;

      const { inst, educator, academicYearDoc, terms, leavePolicies, timetableDoc, courses, cohorts, venues } =
        snapshot;

      const leaveSettings = normalizeInstitutionLeaveSettings(inst.leaveSettings);
      const tz = inst.timezone || 'Asia/Kolkata';
      const todayKey = getTodayDateKeyInTimeZone(tz);
      const nowMin = getMinutesOfDayInTimeZone(tz);
      const timeConfig = inst.timeConfig || cloneDefaultTimeConfig();

      const [balanceInfo, todayProjection] = await Promise.all([
        ensureEducatorLeaveBalances(user.institutionId, selfEducatorId, academicYearDoc?._id?.toString(), {
          educator,
          academicYearDoc,
          policies: leavePolicies,
          existingBalances: snapshot.leaveBalances,
        }),
        resolveDateRange(user.institutionId, {
          from: todayKey,
          to: todayKey,
          educatorId: selfEducatorId,
          includeSessions: true,
          redisUrl: config.REDIS_URL,
          preloaded: {
            institution: inst,
            academicYearDoc,
            terms,
            timetableDoc,
            courses,
            cohorts,
            venues,
            educators: [educator],
          },
        }),
      ]);

      const todayDoc = todayProjection.days[0];
      const sessionsWithClock = (todayDoc?.sessions || []).map((s) => ({
        ...s,
        timeWindow: computeSlotTimeWindow(timeConfig, s.slot, s.duration),
      }));

      const nowSession = sessionsWithClock.find(
        (s) => nowMin >= s.timeWindow.startMinutes && nowMin < s.timeWindow.endMinutes
      );
      const nextSession = sessionsWithClock.find((s) => s.timeWindow.startMinutes > nowMin);

      return {
        calendarVersion: calVer,
        institution: {
          id: inst._id.toString(),
          name: inst.name,
          code: inst.code,
          slug: inst.slug,
          logoUrl: inst.logoUrl || null,
          timezone: tz,
          academicYear: inst.academicYear,
          term: inst.term,
          timeConfig,
          workingWeekConfig: inst.workingWeekConfig,
          leaveSettings,
        },
        educator: {
          id: educator._id.toString(),
          employeeCode: educator.employeeCode,
          name: educator.name,
          email: educator.email,
          departmentId: educator.departmentId?.toString(),
          designation: educator.designation,
          employmentType: educator.employmentType,
          icsFeedEnabled: Boolean(educator.icsFeedEnabled),
          maxHoursPerDay: educator.maxHoursPerDay,
          maxHoursPerWeek: educator.maxHoursPerWeek,
        },
        todayDigest: {
          dateKey: todayKey,
          classification: todayDoc?.classification || 'WORKING_FULL',
          isWorkingDay: Boolean(todayDoc?.isWorkingDay),
          events: todayDoc?.events || [],
          onApprovedLeaveToday: todayDoc?.myLeaveStatus === 'APPROVED',
          myLeaveStatus: todayDoc?.myLeaveStatus,
          nowSession: nowSession || null,
          nextSession: nextSession || null,
          sessions: sessionsWithClock,
          cancelledSessions: todayDoc?.cancelledSessions || [],
          examSessions: todayDoc?.examSessions || [],
        },
        unreadNotificationCount,
        leaveBalances: balanceInfo.balances,
      };
    });

    if (!data) {
      problem(res, 404, 'Profile Not Found', 'Institution or linked educator profile was not found.');
      return;
    }

    res.setHeader('ETag', etag);
    res.status(200).json({ data });
  }

  async function getMySubstitutions(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !isValidObjectId(user.educatorId)) {
      problem(res, 403, 'Educator Profile Not Linked', 'No educator profile is associated with this account.');
      return;
    }

    const items = await TenantContext.run(user.institutionId, async () => {
      const filter: Record<string, any> = {
        institutionId: new Types.ObjectId(user.institutionId),
        substituteEducatorId: new Types.ObjectId(user.educatorId!),
        status: { $in: ['ASSIGNED', 'COMPLETED', 'PROPOSED'] },
      };
      if (typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)) {
        filter.dateKey = { ...(filter.dateKey || {}), $gte: req.query.from };
      }
      if (typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)) {
        filter.dateKey = { ...(filter.dateKey || {}), $lte: req.query.to };
      }

      const docs = await SubstitutionAssignment.find(filter)
        .populate('leaveEducatorId', 'name employeeCode')
        .populate('courseId', 'code name')
        .populate('cohortId', 'code name')
        .populate('venueId', 'code name')
        .sort({ dateKey: 1, period: 1 })
        .lean();

      return docs.map((s) => ({
        id: s._id.toString(),
        dateKey: s.dateKey,
        day: s.day,
        period: s.period,
        sessionDuration: s.sessionDuration,
        sessionType: s.sessionType,
        status: s.status,
        courseCode: (s.courseId as any)?.code || 'COURSE',
        courseName: (s.courseId as any)?.name || '',
        cohortCode: (s.cohortId as any)?.code || 'SEC',
        venueCode: (s.venueId as any)?.code || 'RM',
        coveringForName: (s.leaveEducatorId as any)?.name || 'Colleague',
        coveringForCode: (s.leaveEducatorId as any)?.employeeCode || '',
      }));
    });

    res.status(200).json({ substitutions: items });
  }

  async function listColleagues(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const educators = await TenantContext.run(user.institutionId, () =>
      Educator.find({
        institutionId: new Types.ObjectId(user.institutionId),
        ...(user.educatorId && isValidObjectId(user.educatorId)
          ? { _id: { $ne: new Types.ObjectId(user.educatorId) } }
          : {}),
      })
        .select('name employeeCode departmentId')
        .sort({ name: 1 })
        .lean()
    );
    res.status(200).json({
      colleagues: educators.map((e) => ({
        id: e._id.toString(),
        name: e.name,
        employeeCode: e.employeeCode,
        departmentId: e.departmentId?.toString(),
      })),
    });
  }

  async function getMyIcsConfig(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !isValidObjectId(user.educatorId)) {
      problem(res, 403, 'Educator Profile Not Linked', 'No educator profile is associated with this account.');
      return;
    }
    const ed = await Educator.findById(user.educatorId)
      .select('icsFeedEnabled icsFeedTokenHash')
      .lean();
    res.status(200).json({
      enabled: Boolean(ed?.icsFeedEnabled && ed?.icsFeedTokenHash),
      hasToken: Boolean(ed?.icsFeedTokenHash),
    });
  }

  async function rotateMyIcsToken(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    if (!user.educatorId || !isValidObjectId(user.educatorId)) {
      problem(res, 403, 'Educator Profile Not Linked', 'No educator profile is associated with this account.');
      return;
    }
    const parsed = IcsTokenRotateRequestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(res, 422, 'Validation Error', parsed.error.issues[0]?.message || 'Invalid ICS config payload');
      return;
    }

    const ed = await Educator.findById(user.educatorId);
    if (!ed) {
      problem(res, 404, 'Educator Not Found', 'Linked educator profile does not exist.');
      return;
    }

    let rawToken: string | undefined;
    if (!parsed.data.enabled) {
      ed.icsFeedEnabled = false;
      ed.icsFeedTokenHash = undefined;
    } else if (parsed.data.rotateToken || !ed.icsFeedTokenHash) {
      rawToken = generateSecureToken(24);
      ed.icsFeedTokenHash = hashToken(rawToken);
      ed.icsFeedEnabled = true;
    } else {
      ed.icsFeedEnabled = true;
    }
    await ed.save();

    await recordAuditLog({
      institutionId: user.institutionId,
      userId: user.userId,
      action: 'ICS_FEED_ROTATED',
      resourceType: 'Educator',
      resourceId: ed._id.toString(),
      diff: { enabled: ed.icsFeedEnabled, rotated: Boolean(rawToken) },
      req,
    });

    res.status(200).json({
      enabled: ed.icsFeedEnabled,
      hasToken: Boolean(ed.icsFeedTokenHash),
      ...(rawToken
        ? {
            token: rawToken,
            feedPath: `/api/v1/calendar/feed/teacher/${rawToken}.ics`,
          }
        : {}),
    });
  }

  return {
    listAccounts,
    provisionTeachers,
    uploadTeachersBulk,
    resetPassword,
    updateStatus,
    getMyBootstrap,
    getMyTimetable,
    getMyCalendar,
    getMyTeachingSummary,
    getMySubstitutions,
    listColleagues,
    getMyIcsConfig,
    rotateMyIcsToken,
  };
}
