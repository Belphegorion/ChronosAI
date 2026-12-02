import { Router } from 'express';
import multer from 'multer';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createImportRateLimiter, type RateLimiterOptions } from '../middleware/rateLimiters.js';
import * as importCtrl from '../controllers/importController.js';
import { createTimetableImportController } from '../controllers/timetableImportController.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB memory limit strictly enforced
});

export function createImportRouter(config: EnvConfig, rateLimitOptions?: RateLimiterOptions): Router {
  const router = Router();
  const auth = authenticate(config);
  const importAccess = requireRole('ADMIN', 'COORDINATOR');
  const importLimiter = createImportRateLimiter(config, rateLimitOptions);
  const ttImportCtrl = createTimetableImportController(config);

  // Feature 2: Existing Timetable Import, Audit, Solver Repair & Rollback
  router.get('/timetable/templates/:format', auth, importAccess, asyncHandler(ttImportCtrl.downloadTimetableTemplate));
  router.get('/timetable/sessions', auth, importAccess, asyncHandler(ttImportCtrl.listImportSessions));
  router.post(
    '/timetable/sessions',
    auth,
    importAccess,
    importLimiter,
    upload.single('file'),
    asyncHandler(ttImportCtrl.createImportSession)
  );
  router.get('/timetable/sessions/:id', auth, importAccess, asyncHandler(ttImportCtrl.getImportSession));
  router.delete('/timetable/sessions/:id', auth, importAccess, asyncHandler(ttImportCtrl.cancelImportSession));
  router.post('/timetable/sessions/:id/map', auth, importAccess, asyncHandler(ttImportCtrl.mapImportSession));
  router.post('/timetable/sessions/:id/reconcile', auth, importAccess, asyncHandler(ttImportCtrl.reconcileImportSession));
  router.post('/timetable/sessions/:id/audit', auth, importAccess, asyncHandler(ttImportCtrl.auditImportSession));
  router.patch('/timetable/sessions/:id/issues/:issueId', auth, importAccess, asyncHandler(ttImportCtrl.resolveImportIssue));
  router.post('/timetable/sessions/:id/repair', auth, importAccess, asyncHandler(ttImportCtrl.repairImportSession));
  router.post('/timetable/sessions/:id/commit', auth, importAccess, asyncHandler(ttImportCtrl.commitImportSessionHandler));
  router.post('/timetable/sessions/:id/rollback', auth, importAccess, asyncHandler(ttImportCtrl.rollbackImportSessionHandler));

  // Entity-level CSV Templates & Bulk Imports
  router.get('/templates/:entityType', auth, importAccess, asyncHandler(importCtrl.getCSVTemplate));
  router.post(
    '/csv/:entityType',
    auth,
    importAccess,
    importLimiter,
    upload.single('file'),
    asyncHandler(importCtrl.importCSV)
  );

  return router;
}

