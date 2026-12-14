import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateEnv } from '@chronosai/shared-types';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './db/connection.js';
import { recoverInterruptedSolverJobs, shutdownSolverJobs } from './services/solverJobService.js';
import { logger } from './utils/logger.js';

// Load .env from the working directory, then fill missing values from the monorepo root.
dotenv.config();
const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
dotenv.config({ path: rootEnv });

// Fail fast if required environment variables are missing or invalid
const config = validateEnv(process.env);

// Connect to MongoDB cluster with explicit connection pooling and timeouts
await connectDatabase(config.MONGODB_URI, config);
logger.info(`Connected to MongoDB at ${config.MONGODB_URI.replace(/\/\/[^@]+@/, '//***@')}`);

// Self-heal legacy non-partial Educator (institutionId, email) unique index if present
try {
  const { Educator } = await import('./models/index.js');
  const idxs = await Educator.collection.indexes().catch(() => []);
  const legacyEmailIdx = idxs.find(
    (idx: any) =>
      idx.name === 'institutionId_1_email_1' &&
      (!idx.partialFilterExpression || !idx.partialFilterExpression.email?.$type)
  );
  if (legacyEmailIdx) {
    await Educator.collection.dropIndex('institutionId_1_email_1').catch(() => undefined);
    await Educator.syncIndexes();
  }
} catch {
  // Ignore if collection does not exist yet
}

const recoveredCount = await recoverInterruptedSolverJobs();
if (recoveredCount > 0) {
  logger.warn(`Marked ${recoveredCount} interrupted solver job(s) from previous instance`);
}

const app = createApp(config);

const server = app.listen(config.PORT, () => {
  logger.info(`Gateway running on port ${config.PORT} in ${config.NODE_ENV} mode`);
  logger.info(`Health check available at http://localhost:${config.PORT}/health`);
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutdown signal received: draining active requests and jobs');
  const forceExitTimer = setTimeout(() => {
    logger.error('Force exiting after shutdown timeout');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref?.();

  await shutdownSolverJobs();
  server.close(async () => {
    await disconnectDatabase();
    clearTimeout(forceExitTimer);
    logger.info('HTTP server and MongoDB connection closed');
    process.exit(0);
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { app, server };
