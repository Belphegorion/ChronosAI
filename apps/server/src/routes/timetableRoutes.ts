import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createTimetableController } from '../controllers/timetableController.js';

export function createTimetableRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const controller = createTimetableController(config);

  // POST /api/timetables/solve - Triggers compilation and solving (ADMIN or COORDINATOR)
  router.post(
    '/solve',
    auth,
    requireRole('ADMIN', 'COORDINATOR'),
    asyncHandler(controller.solve)
  );

  // GET /api/timetables - Lists all timetables for active tenant
  router.get(
    '/',
    auth,
    requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'),
    asyncHandler(controller.list)
  );

  // GET /api/timetables/active - Retrieves active published or latest timetable
  router.get(
    '/active',
    auth,
    requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'),
    asyncHandler(controller.getActive)
  );

  // GET /api/timetables/:id - Retrieves timetable with populated session metadata
  router.get(
    '/:id',
    auth,
    requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'),
    asyncHandler(controller.getById)
  );

  // PATCH /api/timetables/:id/publish - Promotes draft to PUBLISHED status (ADMIN only with verified email)
  router.patch(
    '/:id/publish',
    auth,
    requireRole('ADMIN'),
    asyncHandler(controller.publish)
  );

  // POST /api/timetables/:id/disrupt - Autonomous faculty/venue disruption recovery
  router.post(
    '/:id/disrupt',
    auth,
    requireRole('ADMIN', 'COORDINATOR'),
    asyncHandler(controller.disrupt)
  );

  // PATCH /api/timetables/:id/override - Manual override for session restrictions (ADMIN or COORDINATOR)
  router.patch(
    '/:id/override',
    auth,
    requireRole('ADMIN', 'COORDINATOR'),
    asyncHandler(controller.overrideSession)
  );

  // POST /api/timetables/:id/on-the-fly-adjustments - Day-specific live class adjustments (ADMIN or COORDINATOR)
  router.post(
    '/:id/on-the-fly-adjustments',
    auth,
    requireRole('ADMIN', 'COORDINATOR'),
    asyncHandler(controller.adjustDay)
  );

  // POST /api/timetables/:id/revert - Reverts timetable sessions / undoes calculations (ADMIN or COORDINATOR)
  router.post(
    '/:id/revert',
    auth,
    requireRole('ADMIN', 'COORDINATOR'),
    asyncHandler(controller.revert)
  );

  return router;
}
