import type { Request, Response } from 'express';
import {
  BulkTeacherProvisionRequestSchema,
  TeacherResetPasswordRequestSchema,
  type EnvConfig,
} from '@chronosai/shared-types';
import { z } from 'zod';
import {
  AcademicYear,
  Cohort,
  Course,
  Educator,
  ExamTimetable,
  Institution,
  Term,
  Timetable,
  Venue,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { isValidObjectId, resolveDateRange } from '../services/calendarProjectionService.js';
import { evaluateTeachingCompliance } from '../services/teachingComplianceService.js';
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
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      }
    );

    res.status(200).json({ educator: updated });
  }

  // ==================== TEACHER SELF-SERVICE READ-ONLY PORTAL ====================
  // CRITICAL: Every /teacher/me/* handler strictly pins educatorId from req.user.educatorId (JWT)
  // and ignores any ?educatorId query parameter to guarantee zero horizontal IDOR.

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
      const [inst, educator, latestPublished, courses, cohorts, venues] = await Promise.all([
        Institution.findById(user.institutionId).select('name timeConfig workingWeekConfig').lean(),
        Educator.findById(selfEducatorId).lean(),
        Timetable.findOne({ status: 'PUBLISHED' }).sort({ publishedAt: -1, version: -1 }).lean(),
        Course.find({}).select('code name').lean(),
        Cohort.find({}).select('code name').lean(),
        Venue.find({}).select('code name building').lean(),
      ]);

      if (!educator) return null;

      const projection = await resolveDateRange(user.institutionId, {
        from: fromKey,
        to: toKey,
        educatorId: selfEducatorId,
        includeSessions: true,
        redisUrl: config.REDIS_URL,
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
        educator: {
          id: educator._id.toString(),
          employeeCode: educator.employeeCode,
          name: educator.name,
          email: educator.email,
          maxHoursPerDay: educator.maxHoursPerDay,
          maxHoursPerWeek: educator.maxHoursPerWeek,
        },
        institutionName: inst?.name || '',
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
      const [educator, report, examDocs, venues] = await Promise.all([
        Educator.findById(selfEducatorId).lean(),
        evaluateTeachingCompliance(user.institutionId, {
          educatorId: selfEducatorId,
          from: typeof req.query.from === 'string' ? req.query.from : undefined,
          to: typeof req.query.to === 'string' ? req.query.to : undefined,
          redisUrl: config.REDIS_URL,
        }),
        ExamTimetable.find({ status: 'PUBLISHED' }).lean(),
        Venue.find({}).select('code name').lean(),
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
        workload: myWorkload,
        invigilationDuties,
      };
    });

    if (!summary) {
      problem(res, 404, 'Educator Not Found', 'Linked educator profile no longer exists.');
      return;
    }

    res.status(200).json({ data: summary });
  }

  return {
    listAccounts,
    provisionTeachers,
    uploadTeachersBulk,
    resetPassword,
    updateStatus,
    getMyTimetable,
    getMyCalendar,
    getMyTeachingSummary,
  };
}
