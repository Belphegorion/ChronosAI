import type { MigrationDefinition } from './types.js';
import { LeaveDayOccupancy, LeaveLedgerEntry } from '../../models/index.js';
import { buildOccupancySlotKeys } from '../../services/leaveOccupancyService.js';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const migration0007: MigrationDefinition = {
  id: '0007_leave_occupancy_and_ledger',
  name: 'Sync LeaveDayOccupancy & LeaveLedgerEntry indexes and backfill existing balances/active requests',
  description:
    'Creates unique occupancy lock indexes and immutable leave ledger indexes, backfilling initial BACKFILL ledger entries for existing balances and occupancy locks for active requests.',
  up: async (db) => {
    await Promise.all([
      LeaveDayOccupancy.syncIndexes(),
      LeaveLedgerEntry.syncIndexes(),
    ]);

    const balances = await db.collection('leavebalances').find({}).toArray();
    for (const bal of balances) {
      const existingLedgerCount = await db
        .collection('leaveledgerentries')
        .countDocuments({ balanceId: bal._id });
      if (existingLedgerCount === 0) {
        const deltaOpening = round2(Number(bal.openingDays || 0));
        const deltaAccrued = round2(Number(bal.accruedDays || 0));
        const deltaAdjustment = round2(Number(bal.adjustmentDays || 0));
        const deltaPending = round2(Number(bal.pendingDays || 0));
        const deltaUsed = round2(Number(bal.usedDays || 0));
        const deltaAvailable = round2(
          deltaOpening + deltaAccrued + deltaAdjustment - deltaPending - deltaUsed
        );

        await db.collection('leaveledgerentries').insertOne({
          institutionId: bal.institutionId,
          academicYearId: bal.academicYearId,
          balanceId: bal._id,
          educatorId: bal.educatorId,
          leaveCode: String(bal.leaveCode || '').toUpperCase(),
          entryType: 'BACKFILL',
          deltaOpening,
          deltaAccrued,
          deltaAdjustment,
          deltaPending,
          deltaUsed,
          deltaAvailable,
          reason: 'Migration 0007 backfill of existing LeaveBalance snapshot',
          createdAt: bal.createdAt || new Date(),
          _migrated0007: true,
        });
      }
    }

    const activeLeaves = await db
      .collection('leaverequests')
      .find({ status: { $in: ['PENDING_PEER', 'PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] } })
      .toArray();

    for (const req of activeLeaves) {
      const existingOcc = await db
        .collection('leavedayoccupancies')
        .countDocuments({ leaveRequestId: req._id });
      if (existingOcc > 0) continue;

      const slots = buildOccupancySlotKeys({
        fromDateKey: req.fromDateKey,
        toDateKey: req.toDateKey,
        durationMode: req.durationMode || 'FULL_DAY',
        halfDaySession: req.halfDaySession,
        periodSelections: req.periodSelections,
      });

      if (slots.length > 0) {
        const now = new Date();
        await db
          .collection('leavedayoccupancies')
          .insertMany(
            slots.map((s) => ({
              institutionId: req.institutionId,
              educatorId: req.educatorId,
              leaveRequestId: req._id,
              dateKey: s.dateKey,
              slotKey: s.slotKey,
              createdAt: now,
              updatedAt: now,
              _migrated0007: true,
            })),
            { ordered: false }
          )
          .catch(() => undefined);
      }
    }
  },
  down: async (db) => {
    await db.collection('leaveledgerentries').deleteMany({ _migrated0007: true });
    await db.collection('leavedayoccupancies').deleteMany({ _migrated0007: true });
  },
};
