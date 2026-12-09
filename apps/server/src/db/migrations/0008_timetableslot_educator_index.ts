import type { MigrationDefinition } from './types.js';
import { TimetableSlot } from '../../models/index.js';

export const migration0008: MigrationDefinition = {
  id: '0008_timetableslot_educator_index',
  name: 'Create non-partial TimetableSlot compound index for educator queries',
  description:
    'Adds non-partial index { institutionId: 1, timetableId: 1, educatorId: 1 } on timetableslots so educator schedule queries avoid scanning the full timetable partial index.',
  up: async () => {
    await TimetableSlot.syncIndexes();
  },
  down: async (db) => {
    const indexes = await db.collection('timetableslots').indexes().catch(() => []);
    const target = indexes.find((idx: any) => idx.name === 'idx_slot_inst_tt_educator');
    if (target) {
      await db.collection('timetableslots').dropIndex('idx_slot_inst_tt_educator');
    }
  },
};
