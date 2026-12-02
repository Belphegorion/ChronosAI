import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  ImportCommitOptionsSchema,
  ImportFieldMappingSchema,
  ImportIssueResolutionInputSchema,
  type EnvConfig,
} from '@chronosai/shared-types';
import { z } from 'zod';
import { ImportIssue, ImportSession } from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { recordAuditLog } from '../utils/auditLogger.js';
import { recordImportMetric } from '../utils/metrics.js';
import { isValidObjectId } from '../services/calendarProjectionService.js';
import {
  UploadFormatError,
  buildTimetableCsvTemplate,
  buildTimetableXlsxTemplate,
  commitImportSession,
  computeBufferSha256,
  deleteUploadedImportFile,
  extractWorkbook,
  inferAndMapWorkbook,
  inspectUploadFormat,
  reconcileImportEntities,
  repairImportedTimetableWithSolver,
  rollbackImportSession,
  runTimetableImportAudit,
  saveUploadedImportFile,
  type AuditIssueDraft,
  type MappedSlotDraft,
  type ParsedWorkbook,
} from '../services/importPipeline/index.js';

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
  const val = req.params[key];
  return Array.isArray(val) ? val[0] : (val || '');
}

function serializeSession(doc: any) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const hasStoredFile = Boolean(obj.storagePath);
  delete obj.storagePath;
  // Provide lightweight sheet preview (first 15 rows x 16 cols) instead of dumping unbounded raw sheet grids in list/detail responses
  const sheetPreviews = Array.isArray(obj.parsedWorkbook?.sheets)
    ? obj.parsedWorkbook.sheets.map((s: any) => ({
        name: s.name,
        rowCount: s.rowCount,
        colCount: s.colCount,
        mergedCount: s.merges?.length || 0,
        previewRows: (s.rows || []).slice(0, 15).map((r: any[]) =>
          (r || []).slice(0, 16).map((c: any) => ({
            cellRef: c.cellRef,
            rawText: c.rawText,
            isMergedMaster: c.isMergedMaster,
            isMergedSlave: c.isMergedSlave,
            rowSpan: c.rowSpan,
            colSpan: c.colSpan,
          }))
        ),
      }))
    : [];
  const warnings = obj.parsedWorkbook?.warnings || [];
  delete obj.parsedWorkbook;
  return {
    ...obj,
    id: obj._id?.toString(),
    hasStoredFile,
    sheetPreviews,
    extractorWarnings: warnings,
  };
}

function issueIgnoredKey(issue: { code: string; location?: { cellRef?: string; slotId?: string } }): string {
  return `${issue.code}::${issue.location?.slotId || issue.location?.cellRef || ''}`;
}

async function replaceAndPreserveAuditIssues(
  institutionId: string,
  session: any,
  freshAudit: {
    score: number;
    errors: number;
    warnings: number;
    infos: number;
    blocked: boolean;
    issues: AuditIssueDraft[];
  }
) {
  const existing = await ImportIssue.find({ importSessionId: session._id }).lean();
  const ignoredMap = new Map<string, { ignoredReason?: string; resolvedBy?: any; resolvedAt?: Date }>();
  for (const ex of existing) {
    if (ex.resolutionStatus === 'IGNORED') {
      ignoredMap.set(issueIgnoredKey(ex), {
        ignoredReason: ex.ignoredReason,
        resolvedBy: ex.resolvedBy,
        resolvedAt: ex.resolvedAt,
      });
    }
  }

  await ImportIssue.deleteMany({ importSessionId: session._id });

  const docsToInsert = freshAudit.issues.map((draft) => {
    const key = issueIgnoredKey(draft);
    const preservedIgnore = draft.severity !== 'ERROR' ? ignoredMap.get(key) : undefined;
    return {
      institutionId: new Types.ObjectId(institutionId),
      importSessionId: session._id,
      severity: draft.severity,
      category: draft.category,
      code: draft.code,
      location: draft.location || {},
      message: draft.message,
      suggestedFix: draft.suggestedFix,
      resolutionStatus: preservedIgnore ? 'IGNORED' : 'OPEN',
      ignoredReason: preservedIgnore?.ignoredReason,
      resolvedBy: preservedIgnore?.resolvedBy,
      resolvedAt: preservedIgnore?.resolvedAt,
    };
  });

  const inserted =
    docsToInsert.length > 0 ? await ImportIssue.insertMany(docsToInsert) : [];

  const openIssues = inserted.filter((i) => i.resolutionStatus === 'OPEN');
  const openErrors = openIssues.filter((i) => i.severity === 'ERROR').length;
  const openWarnings = openIssues.filter((i) => i.severity === 'WARNING').length;
  const openInfos = openIssues.filter((i) => i.severity === 'INFO').length;
  const recomputedScore = Math.max(
    0,
    Math.min(100, 100 - openErrors * 15 - openWarnings * 4 - openInfos * 1)
  );

  session.auditSummary = {
    score: recomputedScore,
    errors: openErrors,
    warnings: openWarnings,
    infos: openInfos,
    blocked: openErrors > 0,
  };
  await session.save();
  return inserted;
}

const ReconcileBodySchema = z.object({
  decisions: z
    .array(
      z.object({
        groupKey: z.string().min(1),
        canonicalName: z.string().trim().min(1).max(160).optional(),
        confirmed: z.boolean(),
        matchedDbId: z.string().optional(),
      })
    )
    .optional(),
  proposedTimeConfig: z
    .object({
      days: z.array(z.number().int().min(1).max(7)).min(1).optional(),
      dayStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      slotMinutes: z.number().int().min(20).max(120).optional(),
      slotsPerDay: z.number().int().min(1).max(16).optional(),
      breaks: z
        .array(
          z.object({
            afterSlot: z.number().int().min(1),
            minutes: z.number().int().min(5).max(120),
            label: z.string().min(1).max(60),
          })
        )
        .optional(),
    })
    .optional(),
});

export function createTimetableImportController(config: EnvConfig) {
  const mapBodySchema = ImportFieldMappingSchema.partial().extend({
    useAiAssist: z.boolean().optional(),
    defaultCohortName: z.string().trim().max(100).optional(),
    defaultDepartmentCode: z.string().trim().max(30).optional(),
  });

  async function downloadTimetableTemplate(req: Request, res: Response): Promise<void> {
    const format = paramVal(req, 'format').toLowerCase();
    if (format === 'csv') {
      const csv = buildTimetableCsvTemplate();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="chronosai-timetable-import-template.csv"'
      );
      res.status(200).send(csv);
      return;
    }
    if (format === 'xlsx') {
      const buf = await buildTimetableXlsxTemplate();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="chronosai-timetable-import-template.xlsx"'
      );
      res.status(200).send(buf);
      return;
    }
    problem(
      res,
      404,
      'Template Format Not Supported',
      `Unsupported timetable import template format '${format}'. Use 'csv' or 'xlsx'.`
    );
  }

  async function listImportSessions(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const sessions = await TenantContext.run(user.institutionId, async () =>
      ImportSession.find({})
        .select('-parsedWorkbook -mappedSlots -storagePath')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean()
    );
    res.status(200).json({
      sessions: sessions.map((s) => ({
        ...s,
        id: s._id.toString(),
      })),
    });
  }

  async function processImportSessionAsync(params: {
    sessionId: string;
    institutionId: string;
    userId: string;
    fileBuffer: Buffer;
    originalFilename: string;
    mimeType: string;
    useAiAssist: boolean;
    startedAt: number;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    const {
      sessionId,
      institutionId,
      userId,
      fileBuffer,
      originalFilename,
      mimeType,
      useAiAssist,
      startedAt,
      ipAddress,
      userAgent,
    } = params;

    try {
      await TenantContext.run(institutionId, async () => {
        const checkActive = async () => {
          const s = await ImportSession.findById(sessionId);
          if (!s || s.status === 'CANCELLED') return null;
          return s;
        };

        const sess1 = await checkActive();
        if (!sess1) return;

        const workbook = await extractWorkbook(fileBuffer, originalFilename, mimeType);
        const sessAfterExtract = await checkActive();
        if (!sessAfterExtract) return;

        sessAfterExtract.sheetMetadata = workbook.sheets.map((s) => ({
          name: s.name,
          rowCount: s.rowCount,
          colCount: s.colCount,
          mergedCount: s.merges.length,
        }));
        sessAfterExtract.parsedWorkbook = workbook;
        sessAfterExtract.progress = 35;
        await sessAfterExtract.save();

        const mappingResult = await inferAndMapWorkbook(workbook, {
          geminiApiKey: config.GEMINI_API_KEY,
          useAiAssist,
        });
        const sessAfterMap = await checkActive();
        if (!sessAfterMap) return;

        sessAfterMap.detectedLayout = mappingResult.detectedLayout;
        sessAfterMap.mappingConfig = mappingResult.mapping;
        sessAfterMap.aiAssisted = mappingResult.aiAssisted;
        sessAfterMap.progress = 65;
        await sessAfterMap.save();

        const { reconciliation, updatedSlots } = await reconcileImportEntities(
          institutionId,
          mappingResult.mappedSlots,
          mappingResult.proposedTimeConfig
        );
        const sessAfterReconcile = await checkActive();
        if (!sessAfterReconcile) return;

        sessAfterReconcile.proposedTimeConfig = reconciliation.proposedTimeConfig;
        sessAfterReconcile.entityReconciliation = reconciliation;
        sessAfterReconcile.mappedSlots = updatedSlots;
        sessAfterReconcile.parsedPreviewStats = {
          totalSlots: reconciliation.stats.totalSlots,
          distinctCohorts: reconciliation.stats.distinctCohorts,
          distinctEducators: reconciliation.stats.distinctEducators,
          distinctRooms: reconciliation.stats.distinctVenues,
        };
        sessAfterReconcile.progress = 85;
        await sessAfterReconcile.save();

        sessAfterReconcile.status = updatedSlots.length > 0 ? 'MAPPED' : 'UPLOADED';
        sessAfterReconcile.progress = 100;
        await sessAfterReconcile.save();

        await recordAuditLog({
          institutionId,
          userId,
          action: 'IMPORT_STARTED',
          resourceType: 'ImportSession',
          resourceId: sessionId,
          diff: {
            phase: 'CREATED',
            asyncProcessing: true,
            originalFilename,
            format: workbook.format,
            detectedLayout: mappingResult.detectedLayout,
            totalSlots: updatedSlots.length,
          },
          ipAddress,
          userAgent,
        });

        recordImportMetric(performance.now() - startedAt, true);
      });
    } catch (err: any) {
      recordImportMetric(performance.now() - startedAt, false);
      await TenantContext.run(institutionId, async () => {
        const failedSess = await ImportSession.findById(sessionId);
        if (failedSess && failedSess.status !== 'CANCELLED') {
          failedSess.status = 'FAILED';
          failedSess.errorDetail = err?.message || 'Background import processing failed.';
          failedSess.progress = 100;
          await failedSess.save();
        }
        await recordAuditLog({
          institutionId,
          userId,
          action: 'IMPORT_STARTED',
          resourceType: 'ImportSession',
          resourceId: sessionId,
          diff: {
            phase: 'FAILED',
            asyncProcessing: true,
            originalFilename,
            errorDetail: err?.message || 'Background import processing failed.',
          },
          ipAddress,
          userAgent,
        }).catch(() => undefined);
      }).catch(() => undefined);
    }
  }

  async function createImportSession(req: Request, res: Response): Promise<void> {
    const startedAt = performance.now();
    const user = req.user!;
    if (!req.file) {
      recordImportMetric(performance.now() - startedAt, false);
      problem(
        res,
        400,
        'Missing Import File',
        "Upload a timetable file (.xlsx, .csv, or .tsv) using multipart/form-data field 'file'."
      );
      return;
    }

    const modeRaw = String(req.query.mode || req.body?.mode || '').toUpperCase();
    const replaceSessionId = String(req.query.replaceSessionId || req.body?.replaceSessionId || '').trim();
    const useAiAssist = req.body?.useAiAssist !== 'false' && req.body?.useAiAssist !== false;
    const asyncFlag =
      String(req.query.async || req.body?.async || '').toLowerCase() === 'true' ||
      req.body?.async === true;
    const shouldRunAsync = req.file.size >= 150 * 1024 || asyncFlag;
    const sha256 = computeBufferSha256(req.file.buffer);

    try {
      inspectUploadFormat(req.file.buffer, req.file.originalname);
    } catch (err: any) {
      recordImportMetric(performance.now() - startedAt, false);
      if (err instanceof UploadFormatError || err?.status === 422) {
        problem(res, 422, 'Unsupported or Unreadable Timetable File', err.message);
        return;
      }
      throw err;
    }

    let workbook: ParsedWorkbook | null = null;
    if (!shouldRunAsync) {
      try {
        workbook = await extractWorkbook(req.file.buffer, req.file.originalname, req.file.mimetype);
      } catch (err: any) {
        recordImportMetric(performance.now() - startedAt, false);
        if (err instanceof UploadFormatError || err?.status === 422) {
          problem(res, 422, 'Unsupported or Unreadable Timetable File', err.message);
          return;
        }
        throw err;
      }
    }

    const result = await TenantContext.run(user.institutionId, async () => {
      if (replaceSessionId && isValidObjectId(replaceSessionId)) {
        const oldSess = await ImportSession.findById(replaceSessionId);
        if (oldSess && oldSess.status !== 'COMMITTED') {
          deleteUploadedImportFile(oldSess.storagePath);
          oldSess.storagePath = undefined;
          oldSess.parsedWorkbook = undefined;
          oldSess.status = 'CANCELLED';
          await oldSess.save();
        }
      }

      if (modeRaw !== 'NEW_VERSION') {
        const existing = await ImportSession.findOne({
          fileSha256: sha256,
          status: { $nin: ['CANCELLED', 'ROLLED_BACK', 'FAILED'] },
        }).sort({ createdAt: -1 });

        if (existing) {
          const existingIssues = await ImportIssue.find({ importSessionId: existing._id })
            .sort({ severity: 1, category: 1, createdAt: 1 })
            .lean();
          return {
            statusCode: 200 as const,
            body: {
              duplicateDetected: true,
              session: serializeSession(existing),
              issues: existingIssues.map((i) => ({ ...i, id: i._id.toString() })),
            },
          };
        }
      }

      const sessionObjectId = new Types.ObjectId();
      const storagePath = saveUploadedImportFile(
        user.institutionId,
        sessionObjectId.toString(),
        req.file!.originalname,
        req.file!.buffer,
        config.IMPORT_STORAGE_DIR
      );

      const retentionDays = Math.max(1, config.IMPORT_RETENTION_DAYS || 90);
      const retentionExpiresAt = new Date(Date.now() + retentionDays * 86_400_000);

      if (shouldRunAsync) {
        const session = await ImportSession.create({
          _id: sessionObjectId,
          institutionId: new Types.ObjectId(user.institutionId),
          uploadedBy: new Types.ObjectId(user.userId),
          originalFilename: req.file!.originalname,
          mimeType: req.file!.mimetype || 'application/octet-stream',
          fileSizeBytes: req.file!.size,
          fileSha256: sha256,
          storagePath,
          retentionExpiresAt,
          status: 'PROCESSING',
          progress: 15,
          detectedLayout: 'UNKNOWN',
          sheetMetadata: [],
          aiAssisted: false,
        });

        const fileBuffer = Buffer.from(req.file!.buffer);
        const originalFilename = req.file!.originalname;
        const mimeType = req.file!.mimetype || 'application/octet-stream';
        const ipAddress = req.ip;
        const userAgent = req.get('user-agent');

        setImmediate(() => {
          void processImportSessionAsync({
            sessionId: session._id.toString(),
            institutionId: user.institutionId,
            userId: user.userId,
            fileBuffer,
            originalFilename,
            mimeType,
            useAiAssist,
            startedAt,
            ipAddress,
            userAgent,
          });
        });

        return {
          statusCode: 202 as const,
          body: {
            duplicateDetected: false,
            asyncProcessing: true,
            session: serializeSession(session),
            issues: [],
          },
        };
      }

      const parsedWb = workbook!;
      const mappingResult = await inferAndMapWorkbook(parsedWb, {
        geminiApiKey: config.GEMINI_API_KEY,
        useAiAssist,
      });

      const { reconciliation, updatedSlots } = await reconcileImportEntities(
        user.institutionId,
        mappingResult.mappedSlots,
        mappingResult.proposedTimeConfig
      );

      const session = await ImportSession.create({
        _id: sessionObjectId,
        institutionId: new Types.ObjectId(user.institutionId),
        uploadedBy: new Types.ObjectId(user.userId),
        originalFilename: req.file!.originalname,
        mimeType: req.file!.mimetype || 'application/octet-stream',
        fileSizeBytes: req.file!.size,
        fileSha256: sha256,
        storagePath,
        retentionExpiresAt,
        status: updatedSlots.length > 0 ? 'MAPPED' : 'UPLOADED',
        progress: updatedSlots.length > 0 ? 40 : 20,
        detectedLayout: mappingResult.detectedLayout,
        sheetMetadata: parsedWb.sheets.map((s) => ({
          name: s.name,
          rowCount: s.rowCount,
          colCount: s.colCount,
          mergedCount: s.merges.length,
        })),
        parsedWorkbook: parsedWb,
        mappingConfig: mappingResult.mapping,
        aiAssisted: mappingResult.aiAssisted,
        proposedTimeConfig: reconciliation.proposedTimeConfig,
        entityReconciliation: reconciliation,
        mappedSlots: updatedSlots,
        parsedPreviewStats: {
          totalSlots: reconciliation.stats.totalSlots,
          distinctCohorts: reconciliation.stats.distinctCohorts,
          distinctEducators: reconciliation.stats.distinctEducators,
          distinctRooms: reconciliation.stats.distinctVenues,
        },
      });

      await recordAuditLog({
        institutionId: user.institutionId,
        userId: user.userId,
        action: 'IMPORT_STARTED',
        resourceType: 'ImportSession',
        resourceId: session._id.toString(),
        diff: {
          phase: 'CREATED',
          originalFilename: req.file!.originalname,
          format: parsedWb.format,
          detectedLayout: mappingResult.detectedLayout,
          totalSlots: updatedSlots.length,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      recordImportMetric(performance.now() - startedAt, true);

      return {
        statusCode: 201 as const,
        body: {
          duplicateDetected: false,
          session: serializeSession(session),
          issues: [],
        },
      };
    });

    res.status(result.statusCode).json(result.body);
  }

  async function getImportSession(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }

    const found = await TenantContext.run(user.institutionId, async () => {
      const session = await ImportSession.findById(id);
      if (!session) return null;
      const issues = await ImportIssue.find({ importSessionId: session._id })
        .sort({ severity: 1, category: 1, createdAt: 1 })
        .lean();
      return {
        session: serializeSession(session),
        issues: issues.map((i) => ({ ...i, id: i._id.toString() })),
      };
    });

    if (!found) {
      problem(res, 404, 'Import Session Not Found', `Import session '${id}' was not found.`);
      return;
    }
    res.status(200).json(found);
  }

  async function cancelImportSession(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }

    const out = await TenantContext.run(user.institutionId, async () => {
      const session = await ImportSession.findById(id);
      if (!session) return { status: 404 as const };
      if (session.status === 'COMMITTED') {
        return { status: 409 as const };
      }
      deleteUploadedImportFile(session.storagePath);
      session.storagePath = undefined;
      session.parsedWorkbook = undefined;
      session.status = 'CANCELLED';
      await session.save();
      await ImportIssue.deleteMany({ importSessionId: session._id });
      await recordAuditLog({
        institutionId: user.institutionId,
        userId: user.userId,
        action: 'IMPORT_STARTED',
        resourceType: 'ImportSession',
        resourceId: session._id.toString(),
        diff: { phase: 'CANCELLED' },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      return { status: 200 as const };
    });

    if (out.status === 404) {
      problem(res, 404, 'Import Session Not Found', `Import session '${id}' was not found.`);
      return;
    }
    if (out.status === 409) {
      problem(
        res,
        409,
        'Session Already Committed',
        'Committed import sessions cannot be deleted; use POST /rollback instead.'
      );
      return;
    }
    res.status(200).json({ cancelled: true });
  }

  async function mapImportSession(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }
    const parsed = mapBodySchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(res, 422, 'Invalid Mapping Configuration', parsed.error.issues[0]?.message || 'Validation failed');
      return;
    }

    const result = await TenantContext.run(user.institutionId, async () => {
      const session = await ImportSession.findById(id);
      if (!session) return { notFound: true as const };
      if (!session.parsedWorkbook) {
        return { expired: true as const };
      }
      if (
        session.status === 'COMMITTED' ||
        session.status === 'CANCELLED' ||
        session.status === 'PROCESSING' ||
        session.status === 'FAILED'
      ) {
        return { conflict: session.status };
      }

      const { useAiAssist, defaultCohortName, ...userMapping } = parsed.data;
      const mappingResult = await inferAndMapWorkbook(session.parsedWorkbook as ParsedWorkbook, {
        userMapping,
        geminiApiKey: config.GEMINI_API_KEY,
        useAiAssist: useAiAssist ?? false,
        defaultCohortName,
      });

      const { reconciliation, updatedSlots } = await reconcileImportEntities(
        user.institutionId,
        mappingResult.mappedSlots,
        mappingResult.proposedTimeConfig
      );

      await ImportIssue.deleteMany({ importSessionId: session._id });
      session.detectedLayout = mappingResult.detectedLayout;
      session.mappingConfig = mappingResult.mapping;
      session.aiAssisted = mappingResult.aiAssisted;
      session.proposedTimeConfig = reconciliation.proposedTimeConfig;
      session.entityReconciliation = reconciliation;
      session.mappedSlots = updatedSlots;
      session.parsedPreviewStats = {
        totalSlots: reconciliation.stats.totalSlots,
        distinctCohorts: reconciliation.stats.distinctCohorts,
        distinctEducators: reconciliation.stats.distinctEducators,
        distinctRooms: reconciliation.stats.distinctVenues,
      };
      session.auditSummary = undefined;
      session.repairProposal = undefined;
      session.status = 'MAPPED';
      session.progress = 40;
      await session.save();
      return { session: serializeSession(session) };
    });

    if ('notFound' in result) {
      problem(res, 404, 'Import Session Not Found', `Import session '${id}' was not found.`);
      return;
    }
    if ('expired' in result) {
      problem(res, 410, 'Parsed Workbook Unavailable', 'Re-upload the spreadsheet to re-map.');
      return;
    }
    if ('conflict' in result) {
      problem(res, 409, 'Invalid State', `Cannot re-map import session in status '${result.conflict}'.`);
      return;
    }
    res.status(200).json(result);
  }

  async function reconcileImportSession(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }
    const parsed = ReconcileBodySchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(res, 422, 'Invalid Reconciliation Payload', parsed.error.issues[0]?.message || 'Validation failed');
      return;
    }

    const result = await TenantContext.run(user.institutionId, async () => {
      const session = await ImportSession.findById(id);
      if (!session) return { notFound: true as const };
      if (
        session.status === 'COMMITTED' ||
        session.status === 'CANCELLED' ||
        session.status === 'PROCESSING' ||
        session.status === 'FAILED'
      ) {
        return { conflict: session.status };
      }

      const currentTimeCfg: any = {
        ...(session.proposedTimeConfig || {}),
        ...(parsed.data.proposedTimeConfig || {}),
      };
      const existingDecisions =
        parsed.data.decisions ||
        (session.entityReconciliation?.mergeProposals || []).map((p: any) => ({
          groupKey: p.groupKey,
          canonicalName: p.canonicalName,
          confirmed: p.confirmed,
          matchedDbId: p.matchedDbId,
        }));

      const { reconciliation, updatedSlots } = await reconcileImportEntities(
        user.institutionId,
        (session.mappedSlots || []) as MappedSlotDraft[],
        currentTimeCfg,
        existingDecisions
      );

      session.entityReconciliation = reconciliation;
      session.proposedTimeConfig = reconciliation.proposedTimeConfig;
      session.mappedSlots = updatedSlots;
      session.parsedPreviewStats = {
        totalSlots: reconciliation.stats.totalSlots,
        distinctCohorts: reconciliation.stats.distinctCohorts,
        distinctEducators: reconciliation.stats.distinctEducators,
        distinctRooms: reconciliation.stats.distinctVenues,
      };
      session.status = 'RECONCILED';
      session.progress = 60;
      await session.save();
      return { session: serializeSession(session) };
    });

    if ('notFound' in result) {
      problem(res, 404, 'Import Session Not Found', `Import session '${id}' was not found.`);
      return;
    }
    if ('conflict' in result) {
      problem(res, 409, 'Invalid State', `Cannot reconcile import session in status '${result.conflict}'.`);
      return;
    }
    res.status(200).json(result);
  }

  async function auditImportSession(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }

    const result = await TenantContext.run(user.institutionId, async () => {
      const session = await ImportSession.findById(id);
      if (!session) return { notFound: true as const };
      if (
        session.status === 'COMMITTED' ||
        session.status === 'CANCELLED' ||
        session.status === 'PROCESSING' ||
        session.status === 'FAILED'
      ) {
        return { conflict: session.status };
      }

      const slots = (session.mappedSlots || []) as MappedSlotDraft[];
      const audit = await runTimetableImportAudit(user.institutionId, slots, {
        proposedTimeConfig: session.proposedTimeConfig as any,
        mergeProposals: session.entityReconciliation?.mergeProposals,
      });

      const inserted = await replaceAndPreserveAuditIssues(user.institutionId, session, audit);
      session.status = 'AUDITED';
      session.progress = 80;
      await session.save();

      await recordAuditLog({
        institutionId: user.institutionId,
        userId: user.userId,
        action: 'IMPORT_STARTED',
        resourceType: 'ImportSession',
        resourceId: session._id.toString(),
        diff: { phase: 'AUDITED', auditSummary: session.auditSummary },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      return {
        session: serializeSession(session),
        issues: inserted.map((i) => ({ ...i.toObject(), id: i._id.toString() })),
      };
    });

    if ('notFound' in result) {
      problem(res, 404, 'Import Session Not Found', `Import session '${id}' was not found.`);
      return;
    }
    if ('conflict' in result) {
      problem(res, 409, 'Invalid State', `Cannot audit import session in status '${result.conflict}'.`);
      return;
    }
    res.status(200).json(result);
  }

  async function resolveImportIssue(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    const issueId = paramVal(req, 'issueId');
    if (!isValidObjectId(id) || !isValidObjectId(issueId)) {
      problem(res, 400, 'Invalid ID', 'Valid import session and issue IDs are required.');
      return;
    }

    const parsed = ImportIssueResolutionInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(res, 422, 'Invalid Resolution Payload', parsed.error.issues[0]?.message || 'Validation failed');
      return;
    }

    const outcome = await TenantContext.run(user.institutionId, async () => {
      const session = await ImportSession.findById(id);
      if (!session) return { status: 404 as const, message: `Import session '${id}' not found.` };
      if (
        session.status === 'COMMITTED' ||
        session.status === 'CANCELLED' ||
        session.status === 'PROCESSING' ||
        session.status === 'FAILED'
      ) {
        return { status: 409 as const, message: `Session is '${session.status}' and locked.` };
      }

      const issue = await ImportIssue.findOne({ _id: issueId, importSessionId: session._id });
      if (!issue) return { status: 404 as const, message: `Import issue '${issueId}' not found.` };

      const input = parsed.data;
      if (input.resolutionStatus === 'IGNORED') {
        if (issue.severity === 'ERROR') {
          return {
            status: 422 as const,
            message: 'Hard conflict errors cannot be ignored; fix the slot inline or run Solver Repair.',
          };
        }
        issue.resolutionStatus = 'IGNORED';
        issue.ignoredReason = input.ignoredReason;
        issue.resolvedBy = new Types.ObjectId(user.userId);
        issue.resolvedAt = new Date();
        await issue.save();

        const allIssues = await ImportIssue.find({ importSessionId: session._id })
          .sort({ severity: 1, category: 1, createdAt: 1 })
          .lean();
        const openIssues = allIssues.filter((i) => i.resolutionStatus === 'OPEN');
        const errs = openIssues.filter((i) => i.severity === 'ERROR').length;
        const warns = openIssues.filter((i) => i.severity === 'WARNING').length;
        const infos = openIssues.filter((i) => i.severity === 'INFO').length;
        session.auditSummary = {
          score: Math.max(0, Math.min(100, 100 - errs * 15 - warns * 4 - infos * 1)),
          errors: errs,
          warnings: warns,
          infos,
          blocked: errs > 0,
        };
        await session.save();
        return {
          status: 200 as const,
          data: {
            session: serializeSession(session),
            issues: allIssues.map((i) => ({ ...i, id: i._id.toString() })),
          },
        };
      }

      let slots = [...((session.mappedSlots || []) as MappedSlotDraft[])];

      if (input.resolutionStatus === 'FIXED_INLINE') {
        if (!input.inlinePatch) {
          return { status: 422 as const, message: 'inlinePatch fields are required when resolutionStatus is FIXED_INLINE.' };
        }
        const targetSlotId = input.inlinePatch.slotIndex || issue.location?.slotId;
        const idx = slots.findIndex((s) => s.slotId === targetSlotId);
        if (idx === -1) {
          return { status: 404 as const, message: `Target slot '${targetSlotId}' no longer exists.` };
        }
        const curr = slots[idx];
        slots[idx] = {
          ...curr,
          day: input.inlinePatch.day ?? curr.day,
          startSlot: input.inlinePatch.startSlot ?? curr.startSlot,
          duration: input.inlinePatch.duration ?? curr.duration,
          courseRaw: input.inlinePatch.courseRaw ?? curr.courseRaw,
          educatorRaw: input.inlinePatch.educatorRaw ?? curr.educatorRaw,
          venueRaw: input.inlinePatch.venueRaw ?? curr.venueRaw,
          cohortRaw: input.inlinePatch.cohortRaw ?? curr.cohortRaw,
          sessionType: input.inlinePatch.sessionType ?? curr.sessionType,
        };
      } else if (input.resolutionStatus === 'SUGGESTION_ACCEPTED') {
        const sug = issue.suggestedFix;
        if (!sug) {
          return { status: 422 as const, message: 'This issue does not have an automatic suggested fix.' };
        }
        if (sug.action === 'DROP_DUPLICATE' && issue.location?.slotId) {
          slots = slots.filter((s) => s.slotId !== issue.location.slotId);
        } else if (sug.action === 'MERGE_VARIANT' && sug.patch?.groupKey) {
          const mergeProposals = session.entityReconciliation?.mergeProposals || [];
          const decisions = mergeProposals.map((p: any) =>
            p.groupKey === sug.patch!.groupKey
              ? {
                  groupKey: p.groupKey,
                  canonicalName: sug.patch!.canonicalName || p.canonicalName,
                  confirmed: true,
                  matchedDbId: p.matchedDbId,
                }
              : {
                  groupKey: p.groupKey,
                  canonicalName: p.canonicalName,
                  confirmed: p.confirmed,
                  matchedDbId: p.matchedDbId,
                }
          );
          const rec = await reconcileImportEntities(
            user.institutionId,
            slots,
            session.proposedTimeConfig as any,
            decisions
          );
          slots = rec.updatedSlots;
          session.entityReconciliation = rec.reconciliation;
        } else if (sug.patch && issue.location?.slotId) {
          slots = slots.map((s) =>
            s.slotId === issue.location.slotId ? { ...s, ...(sug.patch as any) } : s
          );
        }
      } else {
        issue.resolutionStatus = input.resolutionStatus;
        await issue.save();
      }

      session.mappedSlots = slots;
      const freshAudit = await runTimetableImportAudit(user.institutionId, slots, {
        proposedTimeConfig: session.proposedTimeConfig as any,
        mergeProposals: session.entityReconciliation?.mergeProposals,
      });
      const updatedIssues = await replaceAndPreserveAuditIssues(
        user.institutionId,
        session,
        freshAudit
      );

      await recordAuditLog({
        institutionId: user.institutionId,
        userId: user.userId,
        action: 'IMPORT_STARTED',
        resourceType: 'ImportIssue',
        resourceId: issue._id.toString(),
        diff: { phase: 'ISSUE_RESOLVED', resolutionStatus: input.resolutionStatus, code: issue.code },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      return {
        status: 200 as const,
        data: {
          session: serializeSession(session),
          issues: updatedIssues.map((i) => ({ ...i.toObject(), id: i._id.toString() })),
        },
      };
    });

    if (outcome.status !== 200) {
      problem(res, outcome.status, 'Issue Resolution Failed', outcome.message);
      return;
    }
    res.status(200).json(outcome.data);
  }

  async function repairImportSession(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }

    const result = await TenantContext.run(user.institutionId, async () => {
      const session = await ImportSession.findById(id);
      if (!session) return { status: 404 as const, message: `Import session '${id}' not found.` };
      if (
        session.status === 'COMMITTED' ||
        session.status === 'CANCELLED' ||
        session.status === 'PROCESSING' ||
        session.status === 'FAILED'
      ) {
        return { status: 409 as const, message: `Session is '${session.status}' and cannot be repaired.` };
      }

      const slots = (session.mappedSlots || []) as MappedSlotDraft[];
      if (slots.length === 0) {
        return { status: 422 as const, message: 'Import session has no mapped slots to repair.' };
      }

      const openErrors = await ImportIssue.find({
        importSessionId: session._id,
        severity: 'ERROR',
        resolutionStatus: 'OPEN',
      }).lean();

      const conflictingSlotIds = new Set<string>(
        openErrors.map((i) => i.location?.slotId).filter((s): s is string => Boolean(s))
      );

      if (conflictingSlotIds.size === 0) {
        return {
          status: 200 as const,
          data: {
            repaired: false,
            message: 'No open slot-level hard errors require OR-Tools solver repair.',
            session: serializeSession(session),
            diff: [],
            issues: (await ImportIssue.find({ importSessionId: session._id }).lean()).map((i) => ({
              ...i,
              id: i._id.toString(),
            })),
          },
        };
      }

      const repairOut = await repairImportedTimetableWithSolver(
        user.institutionId,
        slots,
        conflictingSlotIds,
        config.SOLVER_URL,
        session.proposedTimeConfig as any
      );

      session.mappedSlots = repairOut.repairedSlots;
      session.repairProposal = {
        solverStatus: repairOut.solverStatus,
        solveTimeMs: repairOut.solveTimeMs,
        diff: repairOut.diff,
        appliedAt: new Date(),
      };

      const freshAudit = await runTimetableImportAudit(user.institutionId, repairOut.repairedSlots, {
        proposedTimeConfig: session.proposedTimeConfig as any,
        mergeProposals: session.entityReconciliation?.mergeProposals,
      });

      const updatedIssues = await replaceAndPreserveAuditIssues(
        user.institutionId,
        session,
        freshAudit
      );
      session.status = 'AUDITED';
      session.progress = 90;
      await session.save();

      await recordAuditLog({
        institutionId: user.institutionId,
        userId: user.userId,
        action: 'IMPORT_STARTED',
        resourceType: 'ImportSession',
        resourceId: session._id.toString(),
        diff: {
          phase: 'SOLVER_REPAIR_APPLIED',
          solverStatus: repairOut.solverStatus,
          changedCount: repairOut.diff.filter((d) => d.changed).length,
          remainingErrors: session.auditSummary?.errors ?? 0,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      return {
        status: 200 as const,
        data: {
          repaired: true,
          solverStatus: repairOut.solverStatus,
          solveTimeMs: repairOut.solveTimeMs,
          diff: repairOut.diff,
          session: serializeSession(session),
          issues: updatedIssues.map((i) => ({ ...i.toObject(), id: i._id.toString() })),
        },
      };
    });

    if (result.status !== 200) {
      problem(res, result.status, 'Import Solver Repair Failed', result.message);
      return;
    }
    res.status(200).json(result.data);
  }

  async function commitImportSessionHandler(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }

    const parsed = ImportCommitOptionsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      problem(res, 422, 'Invalid Commit Options', parsed.error.issues[0]?.message || 'Validation failed');
      return;
    }

    const startedAt = performance.now();
    try {
      const out = await commitImportSession(
        user.institutionId,
        id,
        user.userId,
        parsed.data,
        { ipAddress: req.ip, userAgent: req.get('user-agent') }
      );
      recordImportMetric(performance.now() - startedAt, true);

      res.status(200).json({
        session: serializeSession(out.session),
        timetable: out.timetable
          ? { ...out.timetable, id: out.timetable._id?.toString() || out.timetable.id }
          : null,
        ledger: out.ledger,
      });
    } catch (err) {
      recordImportMetric(performance.now() - startedAt, false);
      throw err;
    }
  }

  async function rollbackImportSessionHandler(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const id = paramVal(req, 'id');
    if (!isValidObjectId(id)) {
      problem(res, 400, 'Invalid Import Session ID', `'${id}' is not a valid import session ID.`);
      return;
    }

    const out = await rollbackImportSession(
      user.institutionId,
      id,
      user.userId,
      { ipAddress: req.ip, userAgent: req.get('user-agent') }
    );

    res.status(200).json(out);
  }

  return {
    downloadTimetableTemplate,
    listImportSessions,
    createImportSession,
    getImportSession,
    cancelImportSession,
    mapImportSession,
    reconcileImportSession,
    auditImportSession,
    resolveImportIssue,
    repairImportSession,
    commitImportSessionHandler,
    rollbackImportSessionHandler,
  };
}
