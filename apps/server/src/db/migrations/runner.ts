import mongoose from 'mongoose';
import { SchemaMigration } from './SchemaMigration.js';
import type { MigrationDefinition } from './types.js';
import { migration0001 } from './0001_normalize_timeconfig_and_session_aliases.js';
import { migration0002 } from './0002_sync_optimized_indexes.js';
import { migration0003 } from './0003_backfill_generation_runs_and_slots.js';
import { migration0004 } from './0004_calendar_and_working_week.js';
import { migration0005 } from './0005_educator_optional_email_and_imports.js';
import { migration0006 } from './0006_teacher_leave_and_substitutions.js';
import { migration0007 } from './0007_leave_occupancy_and_ledger.js';
import { migration0008 } from './0008_timetableslot_educator_index.js';

export const ALL_MIGRATIONS: MigrationDefinition[] = [
  migration0001,
  migration0002,
  migration0003,
  migration0004,
  migration0005,
  migration0006,
  migration0007,
  migration0008,
];

export interface MigrationStatusEntry {
  id: string;
  name: string;
  applied: boolean;
  appliedAt?: Date;
  durationMs?: number;
}

export async function getMigrationStatus(): Promise<MigrationStatusEntry[]> {
  const appliedDocs = await SchemaMigration.find({}).sort({ migrationId: 1 }).lean();
  const appliedMap = new Map(appliedDocs.map((d) => [d.migrationId, d]));

  return ALL_MIGRATIONS.map((m) => {
    const rec = appliedMap.get(m.id);
    return {
      id: m.id,
      name: m.name,
      applied: Boolean(rec),
      appliedAt: rec?.appliedAt,
      durationMs: rec?.durationMs,
    };
  });
}

export async function runMigrationsUp(): Promise<string[]> {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB connection is not ready for migrations.');
  }
  await SchemaMigration.syncIndexes();

  const appliedDocs = await SchemaMigration.find({}).lean();
  const appliedIds = new Set(appliedDocs.map((d) => d.migrationId));
  const newlyApplied: string[] = [];

  for (const migration of ALL_MIGRATIONS) {
    if (appliedIds.has(migration.id)) continue;
    const start = Date.now();
    await migration.up(db);
    const durationMs = Date.now() - start;
    await SchemaMigration.create({
      migrationId: migration.id,
      name: migration.name,
      appliedAt: new Date(),
      durationMs,
    });
    newlyApplied.push(migration.id);
  }

  return newlyApplied;
}

export async function rollbackLastMigration(steps = 1): Promise<string[]> {
  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('MongoDB connection is not ready for migration rollback.');
  }

  const appliedDocs = await SchemaMigration.find({})
    .sort({ appliedAt: -1, migrationId: -1 })
    .limit(steps)
    .lean();

  const migrationMap = new Map(ALL_MIGRATIONS.map((m) => [m.id, m]));
  const rolledBack: string[] = [];

  for (const doc of appliedDocs) {
    const migration = migrationMap.get(doc.migrationId);
    if (!migration) {
      throw new Error(`Migration definition not found for '${doc.migrationId}'`);
    }
    await migration.down(db);
    await SchemaMigration.deleteOne({ _id: doc._id });
    rolledBack.push(doc.migrationId);
  }

  return rolledBack;
}
