import { createHash } from 'crypto';
import type { MigrationDefinition } from './types.js';
import { Timetable, TimetableSlot, GenerationRun, CourseOffering } from '../../models/index.js';
import { syncTimetableSlots } from '../../models/TimetableSlot.js';

export const migration0003: MigrationDefinition = {
  id: '0003_backfill_generation_runs_and_slots',
  name: 'Backfill GenerationRun records and normalized TimetableSlot occupancy rows',
  description:
    'Creates reproducible GenerationRun audit entries and normalized TimetableSlot occupancy documents for legacy timetables created before Phase 1b.',
  up: async (db) => {
    const timetables = await Timetable.find({
      $or: [{ generationRunId: { $exists: false } }, { generationRunId: null }],
    })
      .setOptions({ skipTenantScoping: true })
      .lean();

    for (const tt of timetables) {
      const inst = await db.collection('institutions').findOne({ _id: tt.institutionId });
      const electiveOfferings = await CourseOffering.find({
        institutionId: tt.institutionId,
        electiveBasketId: { $ne: null },
      })
        .setOptions({ skipTenantScoping: true })
        .select('_id')
        .lean();
      const electiveIds = new Set(electiveOfferings.map((o: any) => o._id.toString()));

      const inputHash = createHash('sha256')
        .update(
          JSON.stringify({
            legacyBackfill: true,
            timetableId: tt._id.toString(),
            academicYear: tt.academicYear,
            term: tt.term,
            sessionCount: tt.sessions?.length ?? 0,
          })
        )
        .digest('hex');

      const run = await GenerationRun.create({
        institutionId: tt.institutionId,
        timetableId: tt._id,
        academicYear: tt.academicYear,
        term: tt.term,
        inputHash,
        status: (tt.metrics?.solverStatus as any) || 'FEASIBLE',
        timeConfigSnapshot: inst?.timeConfig || {},
        constraintsSnapshot: [],
        entityCountsSnapshot: {
          cohorts: 0,
          studentGroups: 0,
          educators: 0,
          venues: 0,
          courses: 0,
          offerings: 0,
          electiveBaskets: 0,
          hodRules: 0,
        },
        solverParams: { incrementalMode: false },
        metrics: {
          solveTimeMs: tt.metrics?.solveTimeMs ?? 0,
          objectiveValue: tt.metrics?.objectiveValue ?? 0,
          gapPercent: tt.metrics?.gapPercent ?? 0,
          musExplanation: tt.musExplanation,
        },
        cacheHit: false,
        completedAt: tt.createdAt || new Date(),
      });

      await db.collection('timetables').updateOne(
        { _id: tt._id },
        { $set: { generationRunId: run._id, _migrated0003RunId: run._id } }
      );

      // Best-effort slot backfill; skip cleanly if a legacy fixture had colliding test slots
      try {
        await syncTimetableSlots(
          {
            _id: tt._id,
            institutionId: tt.institutionId,
            sessions: (tt.sessions || []) as any,
          },
          electiveIds
        );
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
        await TimetableSlot.deleteMany({
          institutionId: tt.institutionId,
          timetableId: tt._id,
        }).setOptions({ skipTenantScoping: true });
      }
    }
  },
  down: async (db) => {
    const cursor = db
      .collection('timetables')
      .find({ _migrated0003RunId: { $exists: true } });

    const runIds: any[] = [];
    const ttIds: any[] = [];
    for await (const tt of cursor) {
      ttIds.push(tt._id);
      if (tt._migrated0003RunId) runIds.push(tt._migrated0003RunId);
    }

    if (runIds.length > 0) {
      await db.collection('generationruns').deleteMany({ _id: { $in: runIds } });
    }
    if (ttIds.length > 0) {
      await db.collection('timetableslots').deleteMany({ timetableId: { $in: ttIds } });
      await db.collection('timetables').updateMany(
        { _id: { $in: ttIds } },
        { $unset: { generationRunId: '', _migrated0003RunId: '' } }
      );
    }
  },
};
