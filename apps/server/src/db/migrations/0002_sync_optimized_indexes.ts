import * as Models from '../../models/index.js';
import type { MigrationDefinition } from './types.js';

const MODEL_LIST = [
  Models.Institution,
  Models.User,
  Models.RefreshToken,
  Models.Department,
  Models.Program,
  Models.Cohort,
  Models.StudentGroup,
  Models.VenueType,
  Models.Venue,
  Models.Educator,
  Models.Course,
  Models.ElectiveBasket,
  Models.CourseOffering,
  Models.DynamicHODRule,
  Models.Timetable,
  Models.TimetableSlot,
  Models.GenerationRun,
  Models.SolverJob,
  Models.AIConstraintAudit,
  Models.AuditLog,
];

export const migration0002: MigrationDefinition = {
  id: '0002_sync_optimized_indexes',
  name: 'Drop redundant single-field indexes and create compound sort & unique slot indexes',
  description:
    'Synchronizes Mongoose indexes so redundant prefix indexes are removed and compound sort / partial unique slot indexes exist cleanly.',
  up: async (_db) => {
    for (const modelRef of MODEL_LIST) {
      await modelRef.syncIndexes();
    }
  },
  down: async (db) => {
    const drops: Array<[string, string]> = [
      ['departments', 'institutionId_1_name_1'],
      ['programs', 'institutionId_1_name_1'],
      ['educators', 'institutionId_1_name_1'],
      ['venuetypes', 'institutionId_1_name_1'],
      ['timetables', 'institutionId_1_status_1_publishedAt_-1_version_-1_createdAt_-1'],
      ['timetables', 'institutionId_1_createdAt_-1'],
      ['timetables', 'institutionId_1_version_-1_createdAt_-1'],
      ['timetables', 'institutionId_1_academicYear_1_term_1_version_-1'],
    ];
    for (const [colName, idxName] of drops) {
      const col = db.collection(colName);
      const exists = await col.indexExists(idxName).catch(() => false);
      if (exists) {
        await col.dropIndex(idxName).catch(() => undefined);
      }
    }
  },
};
