import { Router } from 'express';
import multer from 'multer';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createIcsFeedRateLimiter } from '../middleware/rateLimiters.js';
import { createCalendarController } from '../controllers/calendarController.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

export function createCalendarRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const controller = createCalendarController(config);

  const adminCoord = requireRole('ADMIN', 'COORDINATOR');
  const adminCoordHod = requireRole('ADMIN', 'COORDINATOR', 'HOD');
  const readAll = requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER', 'TEACHER');
  const icsLimiter = createIcsFeedRateLimiter(config);

  // Public tokenized read-only ICS subscription feed (privacy-redacted, rate-limited, token-scrubbed in logs)
  router.get('/feed/teacher/:tokenFile', icsLimiter, asyncHandler(controller.getTeacherTokenIcsFeed));

  // Academic Years
  router.get('/academic-years', auth, readAll, asyncHandler(controller.listAcademicYears));
  router.post('/academic-years', auth, adminCoord, asyncHandler(controller.createAcademicYear));
  router.patch('/academic-years/:id', auth, adminCoord, asyncHandler(controller.updateAcademicYear));
  router.post('/academic-years/:id/activate', auth, adminCoord, asyncHandler(controller.activateAcademicYear));
  router.delete('/academic-years/:id', auth, adminCoord, asyncHandler(controller.deleteAcademicYear));

  // Terms
  router.get('/terms', auth, readAll, asyncHandler(controller.listTerms));
  router.post('/terms', auth, adminCoord, asyncHandler(controller.createTerm));
  router.patch('/terms/:id', auth, adminCoord, asyncHandler(controller.updateTerm));
  router.delete('/terms/:id', auth, adminCoord, asyncHandler(controller.deleteTerm));

  // Events & Bulk Operations
  router.get('/events', auth, readAll, asyncHandler(controller.listEvents));
  router.post('/events', auth, adminCoordHod, asyncHandler(controller.createEvent));
  router.patch('/events/:id', auth, adminCoordHod, asyncHandler(controller.updateEvent));
  router.delete('/events/:id', auth, adminCoordHod, asyncHandler(controller.deleteEvent));
  router.post('/events/batch', auth, adminCoordHod, asyncHandler(controller.batchActionEvents));

  // Bulk Import (.csv / .xlsx / .ics) & Holiday Suggestions
  router.post(
    '/events/import/preview',
    auth,
    adminCoordHod,
    upload.single('file'),
    asyncHandler(controller.previewEventsImport)
  );
  router.post('/events/import/commit', auth, adminCoordHod, asyncHandler(controller.commitEventsImport));
  router.get('/holiday-packs', auth, readAll, asyncHandler(controller.listHolidayPacks));
  router.get('/holidays/suggest', auth, adminCoordHod, asyncHandler(controller.previewSuggestedHolidays));

  // Range Projection, Teaching Compliance & Exceptions
  router.get('/range', auth, readAll, asyncHandler(controller.getRangeProjection));
  router.get('/teaching-summary', auth, readAll, asyncHandler(controller.getTeachingSummary));
  router.get('/exceptions', auth, readAll, asyncHandler(controller.listDayExceptions));
  router.post('/exceptions', auth, adminCoordHod, asyncHandler(controller.createDayException));
  router.delete('/exceptions/:id', auth, adminCoordHod, asyncHandler(controller.deleteDayException));

  // Exam Timetables
  router.get('/exam-timetables', auth, readAll, asyncHandler(controller.listExamTimetables));
  router.get('/exam-timetables/:id', auth, readAll, asyncHandler(controller.getExamTimetable));
  router.post('/exam-timetables', auth, adminCoordHod, asyncHandler(controller.createExamTimetable));
  router.patch('/exam-timetables/:id', auth, adminCoordHod, asyncHandler(controller.updateExamTimetable));
  router.delete('/exam-timetables/:id', auth, adminCoordHod, asyncHandler(controller.deleteExamTimetable));
  router.post('/exam-timetables/validate', auth, adminCoordHod, asyncHandler(controller.validateExamPayload));
  router.post('/exam-timetables/auto-arrange', auth, adminCoordHod, asyncHandler(controller.autoArrangeExam));
  router.post('/exam-timetables/:id/publish', auth, adminCoordHod, asyncHandler(controller.publishExam));

  return router;
}
