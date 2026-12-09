import { cloneDefaultInstitutionLeaveSettings } from '@chronosai/shared-types';
import type { MigrationDefinition } from './types.js';
import {
  AuditLog,
  DevicePushToken,
  Educator,
  Institution,
  LeaveBalance,
  LeavePolicyConfig,
  LeaveRequest,
  Notification,
  RefreshToken,
  SubstitutionAssignment,
} from '../../models/index.js';

export const migration0006: MigrationDefinition = {
  id: '0006_teacher_leave_and_substitutions',
  name: 'Add Educator leave/ICS metadata, Institution leaveSettings, RefreshToken device metadata, and Leave/Substitution/Notification indexes',
  description:
    'Safely backfills additive Educator and Institution leave fields and synchronizes indexes for DevicePushToken, LeavePolicyConfig, LeaveBalance, LeaveRequest, SubstitutionAssignment, and Notification.',
  up: async (db) => {
    const defaultSettings = cloneDefaultInstitutionLeaveSettings();

    await db.collection('institutions').updateMany(
      { leaveSettings: { $exists: false } },
      { $set: { leaveSettings: defaultSettings, _migrated0006LeaveSettings: true } }
    );

    await db.collection('educators').updateMany(
      {
        $or: [
          { employmentType: { $exists: false } },
          { leaveEligible: { $exists: false } },
          { icsFeedEnabled: { $exists: false } },
        ],
      },
      {
        $set: {
          employmentType: 'PERMANENT',
          leaveEligible: true,
          icsFeedEnabled: false,
          _migrated0006: true,
        },
      }
    );

    await db.collection('refreshtokens').updateMany(
      { platform: { $exists: false } },
      { $set: { platform: 'web', _migrated0006: true } }
    );

    await Promise.all([
      Educator.syncIndexes(),
      Institution.syncIndexes(),
      RefreshToken.syncIndexes(),
      AuditLog.syncIndexes(),
      DevicePushToken.syncIndexes(),
      LeavePolicyConfig.syncIndexes(),
      LeaveBalance.syncIndexes(),
      LeaveRequest.syncIndexes(),
      SubstitutionAssignment.syncIndexes(),
      Notification.syncIndexes(),
    ]);
  },
  down: async (db) => {
    await db.collection('institutions').updateMany(
      { _migrated0006LeaveSettings: true },
      { $unset: { leaveSettings: '', _migrated0006LeaveSettings: '' } }
    );

    await db.collection('educators').updateMany(
      { _migrated0006: true },
      {
        $unset: {
          employmentType: '',
          leaveEligible: '',
          icsFeedEnabled: '',
          icsFeedTokenHash: '',
          _migrated0006: '',
        },
      }
    );

    await db.collection('refreshtokens').updateMany(
      { _migrated0006: true },
      {
        $unset: {
          platform: '',
          deviceId: '',
          deviceName: '',
          appVersion: '',
          lastUsedAt: '',
          _migrated0006: '',
        },
      }
    );

    await db.collection('educators').dropIndex('icsFeedTokenHash_1').catch(() => undefined);
    await db.collection('refreshtokens').dropIndex('institutionId_1_userId_1_deviceId_1').catch(() => undefined);
  },
};
