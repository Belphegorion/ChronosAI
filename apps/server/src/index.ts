import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateEnv } from '@chronosai/shared-types';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './db/connection.js';

// Load .env from the working directory, then fill missing values from the monorepo root.
dotenv.config();
const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
dotenv.config({ path: rootEnv });

// Fail fast if required environment variables are missing or invalid
const config = validateEnv(process.env);

// Connect to MongoDB cluster with explicit connection pooling and timeouts
await connectDatabase(config.MONGODB_URI, config);
console.log(`[ChronosAI Database] Connected to MongoDB at ${config.MONGODB_URI.replace(/\/\/[^@]+@/, '//***@')}`);

const app = createApp(config);

const server = app.listen(config.PORT, () => {
  console.log(`[ChronosAI Gateway] Running on port ${config.PORT} in ${config.NODE_ENV} mode`);
  console.log(`[ChronosAI Gateway] Health check available at http://localhost:${config.PORT}/health`);
});

const shutdown = async () => {
  console.log('[ChronosAI Gateway] Shutdown signal received: closing connections');
  server.close(async () => {
    await disconnectDatabase();
    console.log('[ChronosAI Gateway] HTTP server and MongoDB connection closed');
    process.exit(0);
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { app, server };
