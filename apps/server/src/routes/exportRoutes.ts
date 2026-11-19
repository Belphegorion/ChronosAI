import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createExportController } from '../controllers/exportController.js';

export function createExportRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const controller = createExportController(config);
  const exportAccess = requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER');

  // GET /api/exports/pdf/wall-charts?timetableId=:id
  router.get('/pdf/wall-charts', auth, exportAccess, asyncHandler(controller.exportWallChartsPdf));

  // GET /api/exports/csv/master?timetableId=:id
  router.get('/csv/master', auth, exportAccess, asyncHandler(controller.exportMasterCsv));

  // GET /api/exports/csv/cohort/:cohortId?timetableId=:id
  router.get('/csv/cohort/:cohortId', auth, exportAccess, asyncHandler(controller.exportCohortCsv));

  // GET /api/exports/json?timetableId=:id
  router.get('/json', auth, exportAccess, asyncHandler(controller.exportJson));

  return router;
}
