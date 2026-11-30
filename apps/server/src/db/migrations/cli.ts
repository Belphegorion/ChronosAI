import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateEnv } from '@chronosai/shared-types';
import { connectDatabase, disconnectDatabase } from '../connection.js';
import { getMigrationStatus, rollbackLastMigration, runMigrationsUp } from './runner.js';

dotenv.config();
const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../.env');
dotenv.config({ path: rootEnv });

const command = process.argv[2] || 'status';
const arg = process.argv[3];

async function main() {
  const config = validateEnv(process.env);
  await connectDatabase(config.MONGODB_URI, config);

  try {
    if (command === 'up') {
      const applied = await runMigrationsUp();
      console.log(
        applied.length > 0
          ? `[Migrations] Applied: ${applied.join(', ')}`
          : '[Migrations] Database schema is already up to date.'
      );
    } else if (command === 'down') {
      const steps = arg ? Math.max(1, Number(arg) || 1) : 1;
      const rolledBack = await rollbackLastMigration(steps);
      console.log(
        rolledBack.length > 0
          ? `[Migrations] Rolled back: ${rolledBack.join(', ')}`
          : '[Migrations] No applied migrations to roll back.'
      );
    } else if (command === 'status') {
      const entries = await getMigrationStatus();
      console.table(
        entries.map((e) => ({
          id: e.id,
          status: e.applied ? 'APPLIED' : 'PENDING',
          appliedAt: e.appliedAt ? e.appliedAt.toISOString() : '-',
          durationMs: e.durationMs ?? '-',
        }))
      );
    } else {
      console.error(`Unknown migration command '${command}'. Use: up | down [steps] | status`);
      process.exitCode = 1;
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch(async (err) => {
  console.error('[Migrations] Failed:', err);
  await disconnectDatabase().catch(() => undefined);
  process.exit(1);
});
