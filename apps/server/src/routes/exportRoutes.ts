import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createExportController } from '../controllers/exportController.js';
import { createCalendarController } from '../controllers/calendarController.js';

export function createExportRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const controller = createExportController(config);
  const calendarController = createCalendarController(config);
  const exportAccess = requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER');
  const calendarExportAccess = requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER', 'TEACHER');

  // GET /api/exports/pdf/wall-charts?timetableId=:id
  router.get('/pdf/wall-charts', auth, exportAccess, asyncHandler(controller.exportWallChartsPdf));

  // GET /api/exports/csv/master?timetableId=:id
  router.get('/csv/master', auth, exportAccess, asyncHandler(controller.exportMasterCsv));

  // GET /api/exports/excel/master?timetableId=:id & /xlsx/master
  router.get('/excel/master', auth, exportAccess, asyncHandler(controller.exportMasterExcel));
  router.get('/xlsx/master', auth, exportAccess, asyncHandler(controller.exportMasterExcel));

  // GET /api/exports/csv/cohort/:cohortId?timetableId=:id
  router.get('/csv/cohort/:cohortId', auth, exportAccess, asyncHandler(controller.exportCohortCsv));

  // GET /api/exports/excel/cohort/:cohortId?timetableId=:id & /xlsx/cohort/:cohortId
  router.get('/excel/cohort/:cohortId', auth, exportAccess, asyncHandler(controller.exportCohortExcel));
  router.get('/xlsx/cohort/:cohortId', auth, exportAccess, asyncHandler(controller.exportCohortExcel));

  // GET /api/exports/json?timetableId=:id
  router.get('/json', auth, exportAccess, asyncHandler(controller.exportJson));

  // Calendar & Exam Timetable Exports (with college logo + no-logo fallback)
  router.get('/calendar/pdf', auth, calendarExportAccess, asyncHandler(calendarController.exportCalendarPdf));
  router.get('/calendar/xlsx', auth, calendarExportAccess, asyncHandler(calendarController.exportCalendarXlsx));
  router.get('/calendar/ics', auth, calendarExportAccess, asyncHandler(calendarController.exportCalendarIcs));
  router.get('/exam-timetable/pdf', auth, calendarExportAccess, asyncHandler(calendarController.exportExamPdf));
  router.get('/exam-timetable/xlsx', auth, calendarExportAccess, asyncHandler(calendarController.exportExamXlsx));

  return router;
}
