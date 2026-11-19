import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole, requireDepartmentScope } from '../middleware/auth.js';
import * as academicCtrl from '../controllers/academicController.js';

export function createAcademicRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const writeAccess = requireRole('ADMIN', 'COORDINATOR', 'HOD');
  const readAccess = requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER');
  const deptScope = requireDepartmentScope();

  // Departments
  router.get('/departments', auth, readAccess, academicCtrl.getDepartments);
  router.get('/departments/:id', auth, readAccess, academicCtrl.getDepartmentById);
  router.post('/departments', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.createDepartment);
  router.put('/departments/:id', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.updateDepartment);
  router.delete('/departments/:id', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.deleteDepartment);

  // Programs
  router.get('/programs', auth, readAccess, academicCtrl.getPrograms);
  router.get('/programs/:id', auth, readAccess, academicCtrl.getProgramById);
  router.post('/programs', auth, writeAccess, deptScope, academicCtrl.createProgram);
  router.put('/programs/:id', auth, writeAccess, deptScope, academicCtrl.updateProgram);
  router.delete('/programs/:id', auth, writeAccess, deptScope, academicCtrl.deleteProgram);

  // Cohorts & Bulk Generator
  router.post('/cohorts/bulk-generate', auth, writeAccess, deptScope, academicCtrl.bulkGenerateCohorts);
  router.get('/cohorts', auth, readAccess, academicCtrl.getCohorts);
  router.get('/cohorts/:id', auth, readAccess, academicCtrl.getCohortById);
  router.post('/cohorts', auth, writeAccess, deptScope, academicCtrl.createCohort);
  router.put('/cohorts/:id', auth, writeAccess, deptScope, academicCtrl.updateCohort);
  router.delete('/cohorts/:id', auth, writeAccess, deptScope, academicCtrl.deleteCohort);

  // Student Groups
  router.get('/student-groups', auth, readAccess, academicCtrl.getStudentGroups);
  router.get('/student-groups/:id', auth, readAccess, academicCtrl.getStudentGroupById);
  router.post('/student-groups', auth, writeAccess, academicCtrl.createStudentGroup);
  router.put('/student-groups/:id', auth, writeAccess, academicCtrl.updateStudentGroup);
  router.delete('/student-groups/:id', auth, writeAccess, academicCtrl.deleteStudentGroup);

  // Venue Types
  router.get('/venue-types', auth, readAccess, academicCtrl.getVenueTypes);
  router.get('/venue-types/:id', auth, readAccess, academicCtrl.getVenueTypeById);
  router.post('/venue-types', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.createVenueType);
  router.put('/venue-types/:id', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.updateVenueType);
  router.delete('/venue-types/:id', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.deleteVenueType);

  // Venues
  router.get('/venues', auth, readAccess, academicCtrl.getVenues);
  router.get('/venues/:id', auth, readAccess, academicCtrl.getVenueById);
  router.post('/venues', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.createVenue);
  router.put('/venues/:id', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.updateVenue);
  router.delete('/venues/:id', auth, requireRole('ADMIN', 'COORDINATOR'), academicCtrl.deleteVenue);

  // Educators
  router.get('/educators', auth, readAccess, academicCtrl.getEducators);
  router.get('/educators/:id', auth, readAccess, academicCtrl.getEducatorById);
  router.post('/educators', auth, writeAccess, deptScope, academicCtrl.createEducator);
  router.put('/educators/:id', auth, writeAccess, deptScope, academicCtrl.updateEducator);
  router.delete('/educators/:id', auth, writeAccess, deptScope, academicCtrl.deleteEducator);

  // Courses
  router.get('/courses', auth, readAccess, academicCtrl.getCourses);
  router.get('/courses/:id', auth, readAccess, academicCtrl.getCourseById);
  router.post('/courses', auth, writeAccess, deptScope, academicCtrl.createCourse);
  router.put('/courses/:id', auth, writeAccess, deptScope, academicCtrl.updateCourse);
  router.delete('/courses/:id', auth, writeAccess, deptScope, academicCtrl.deleteCourse);

  // Elective Baskets
  router.get('/elective-baskets', auth, readAccess, academicCtrl.getElectiveBaskets);
  router.get('/elective-baskets/:id', auth, readAccess, academicCtrl.getElectiveBasketById);
  router.post('/elective-baskets', auth, writeAccess, deptScope, academicCtrl.createElectiveBasket);
  router.put('/elective-baskets/:id', auth, writeAccess, deptScope, academicCtrl.updateElectiveBasket);
  router.delete('/elective-baskets/:id', auth, writeAccess, deptScope, academicCtrl.deleteElectiveBasket);

  // Course Offerings
  router.get('/offerings', auth, readAccess, academicCtrl.getOfferings);
  router.get('/offerings/:id', auth, readAccess, academicCtrl.getOfferingById);
  router.post('/offerings', auth, writeAccess, academicCtrl.createOffering);
  router.put('/offerings/:id', auth, writeAccess, academicCtrl.updateOffering);
  router.delete('/offerings/:id', auth, writeAccess, academicCtrl.deleteOffering);

  // Dynamic HOD Rules
  router.get('/rules', auth, readAccess, academicCtrl.getRules);
  router.get('/rules/:id', auth, readAccess, academicCtrl.getRuleById);
  router.post('/rules', auth, writeAccess, deptScope, academicCtrl.createRule);
  router.put('/rules/:id', auth, writeAccess, deptScope, academicCtrl.updateRule);
  router.delete('/rules/:id', auth, writeAccess, deptScope, academicCtrl.deleteRule);

  return router;
}
