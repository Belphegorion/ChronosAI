import { cloneDefaultTimeConfig } from '@chronosai/shared-types';
import type { MigrationDefinition } from './types.js';

export const migration0001: MigrationDefinition = {
  id: '0001_normalize_timeconfig_and_session_aliases',
  name: 'Normalize Institution timeConfig defaults and Timetable session aliases',
  description:
    'Backfills incomplete timeConfig blocks from DEFAULT_TIME_CONFIG and synchronizes canonical day/slot/duration fields with legacy dayOfWeek/startSlotIndex/durationSlots aliases.',
  up: async (db) => {
    const defaults = cloneDefaultTimeConfig();
    const institutions = db.collection('institutions');
    const instCursor = institutions.find({});
    for await (const inst of instCursor) {
      const tc = inst.timeConfig || {};
      const needsUpdate =
        !Array.isArray(tc.days) ||
        tc.days.length === 0 ||
        typeof tc.dayStart !== 'string' ||
        typeof tc.slotMinutes !== 'number' ||
        typeof tc.slotsPerDay !== 'number' ||
        !Array.isArray(tc.breaks);
      if (needsUpdate) {
        await institutions.updateOne(
          { _id: inst._id },
          {
            $set: {
              timeConfig: {
                days: Array.isArray(tc.days) && tc.days.length > 0 ? tc.days : defaults.days,
                dayStart: typeof tc.dayStart === 'string' && tc.dayStart ? tc.dayStart : defaults.dayStart,
                slotMinutes:
                  typeof tc.slotMinutes === 'number' && tc.slotMinutes >= 15
                    ? tc.slotMinutes
                    : defaults.slotMinutes,
                slotsPerDay:
                  typeof tc.slotsPerDay === 'number' && tc.slotsPerDay >= 1
                    ? tc.slotsPerDay
                    : defaults.slotsPerDay,
                breaks: Array.isArray(tc.breaks) ? tc.breaks : defaults.breaks,
              },
            },
          }
        );
      }
    }

    const timetables = db.collection('timetables');
    const ttCursor = timetables.find({});
    const bulkOps: any[] = [];
    for await (const tt of ttCursor) {
      let changed = false;
      const sessions = Array.isArray(tt.sessions)
        ? tt.sessions.map((s: any) => {
            const copy = { ...s };
            const day = copy.day ?? copy.dayOfWeek;
            const slot = copy.slot ?? copy.startSlotIndex;
            const duration = copy.duration ?? copy.durationSlots ?? 1;
            if (typeof day === 'number' && (copy.day !== day || copy.dayOfWeek !== day)) {
              copy.day = day;
              copy.dayOfWeek = day;
              changed = true;
            }
            if (typeof slot === 'number' && (copy.slot !== slot || copy.startSlotIndex !== slot)) {
              copy.slot = slot;
              copy.startSlotIndex = slot;
              changed = true;
            }
            if (
              typeof duration === 'number' &&
              (copy.duration !== duration || copy.durationSlots !== duration)
            ) {
              copy.duration = duration;
              copy.durationSlots = duration;
              changed = true;
            }
            return copy;
          })
        : [];

      const updateSet: Record<string, any> = {};
      if (changed) updateSet.sessions = sessions;
      if (tt.status === 'ARCHIVED' && !tt.archivedAt) {
        updateSet.archivedAt = tt.updatedAt || tt.createdAt || new Date();
        updateSet._migrated0001ArchivedAt = true;
      }
      if (Object.keys(updateSet).length > 0) {
        bulkOps.push({
          updateOne: {
            filter: { _id: tt._id },
            update: { $set: updateSet },
          },
        });
      }
      if (bulkOps.length >= 200) {
        await timetables.bulkWrite(bulkOps, { ordered: false });
        bulkOps.length = 0;
      }
    }
    if (bulkOps.length > 0) {
      await timetables.bulkWrite(bulkOps, { ordered: false });
    }
  },
  down: async (db) => {
    await db.collection('timetables').updateMany(
      { _migrated0001ArchivedAt: true },
      { $unset: { archivedAt: '', _migrated0001ArchivedAt: '' } }
    );
  },
};
