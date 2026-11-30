import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateEnv } from '@chronosai/shared-types';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './db/connection.js';
import { recoverInterruptedSolverJobs, shutdownSolverJobs } from './services/solverJobService.js';

// Load .env from the working directory, then fill missing values from the monorepo root.
dotenv.config();
const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
dotenv.config({ path: rootEnv });

// Fail fast if required environment variables are missing or invalid
const config = validateEnv(process.env);

// Connect to MongoDB cluster with explicit connection pooling and timeouts
await connectDatabase(config.MONGODB_URI, config);
console.log(`[ChronosAI Database] Connected to MongoDB at ${config.MONGODB_URI.replace(/\/\/[^@]+@/, '//***@')}`);

const recoveredCount = await recoverInterruptedSolverJobs();
if (recoveredCount > 0) {
  console.log(`[ChronosAI SolverQueue] Marked ${recoveredCount} interrupted solver job(s) from previous instance`);
}

const app = createApp(config);

const server = app.listen(config.PORT, () => {
  console.log(`[ChronosAI Gateway] Running on port ${config.PORT} in ${config.NODE_ENV} mode`);
  console.log(`[ChronosAI Gateway] Health check available at http://localhost:${config.PORT}/health`);
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('[ChronosAI Gateway] Shutdown signal received: draining active requests and jobs');
  const forceExitTimer = setTimeout(() => {
    console.error('[ChronosAI Gateway] Force exiting after shutdown timeout');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref?.();

  await shutdownSolverJobs();
  server.close(async () => {
    await disconnectDatabase();
    clearTimeout(forceExitTimer);
    console.log('[ChronosAI Gateway] HTTP server and MongoDB connection closed');
    process.exit(0);
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { app, server };
