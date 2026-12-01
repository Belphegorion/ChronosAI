import type { MigrationDefinition } from './types.js';
import {
  User,
  Educator,
  ImportSession,
  ImportIssue,
  Timetable,
  AuditLog,
} from '../../models/index.js';

export const migration0005: MigrationDefinition = {
  id: '0005_educator_optional_email_and_imports',
  name: 'Make Educator.email partial-unique optional, extend User for TEACHER accounts, and create import indexes',
  description:
    'Replaces strict Educator (institutionId, email) unique index with partial unique index, adds Teacher/account defaults on User, marks Timetable.origin, and syncs ImportSession/ImportIssue indexes.',
  up: async (db) => {
    const eduCol = db.collection('educators');
    const eduIndexes = await eduCol.indexes().catch(() => []);
    const oldEmailIdx = eduIndexes.find(
      (idx: any) =>
        idx.name === 'institutionId_1_email_1' && !idx.partialFilterExpression
    );
    if (oldEmailIdx) {
      await eduCol.dropIndex('institutionId_1_email_1').catch(() => undefined);
    }

    await db.collection('users').updateMany(
      {
        $or: [
          { status: { $exists: false } },
          { mustChangePassword: { $exists: false } },
          { failedLoginAttempts: { $exists: false } },
        ],
      },
      {
        $set: {
          status: 'ACTIVE',
          mustChangePassword: false,
          failedLoginAttempts: 0,
          _migrated0005: true,
        },
      }
    );

    await db.collection('timetables').updateMany(
      { origin: { $exists: false } },
      { $set: { origin: 'SOLVER', _migrated0005Origin: true } }
    );

    await Promise.all([
      Educator.syncIndexes(),
      User.syncIndexes(),
      ImportSession.syncIndexes(),
      ImportIssue.syncIndexes(),
      Timetable.syncIndexes(),
      AuditLog.syncIndexes(),
    ]);
  },
  down: async (db) => {
    await db.collection('users').updateMany(
      { _migrated0005: true },
      {
        $unset: {
          status: '',
          mustChangePassword: '',
          failedLoginAttempts: '',
          _migrated0005: '',
        },
      }
    );

    await db.collection('timetables').updateMany(
      { _migrated0005Origin: true },
      { $unset: { origin: '', _migrated0005Origin: '' } }
    );

    const eduCol = db.collection('educators');
    await eduCol.dropIndex('institutionId_1_email_1').catch(() => undefined);
    await eduCol.dropIndex('institutionId_1_userId_1').catch(() => undefined);

    // Safely restore strict unique email index only when zero educators have missing/blank emails
    const blankCount = await eduCol.countDocuments({
      $or: [{ email: { $exists: false } }, { email: null }, { email: '' }],
    });
    if (blankCount === 0) {
      await eduCol.createIndex({ institutionId: 1, email: 1 }, { unique: true }).catch(() => undefined);
    }

    await db.collection('users').dropIndex('institutionId_1_educatorId_1').catch(() => undefined);
    await db.collection('users').dropIndex('institutionId_1_status_1_role_1').catch(() => undefined);

    for (const colName of ['importsessions', 'importissues']) {
      const col = db.collection(colName);
      const idxs = await col.indexes().catch(() => []);
      for (const idx of idxs) {
        if (idx.name && idx.name !== '_id_') {
          await col.dropIndex(idx.name).catch(() => undefined);
        }
      }
    }
  },
};
