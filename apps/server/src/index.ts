import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateEnv } from '@chronosai/shared-types';
import mongoose from 'mongoose';
import { createApp } from './app.js';

// Load environment variables from .env (cwd or monorepo root)
dotenv.config();
if (!process.env.MONGODB_URI) {
  const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
  dotenv.config({ path: rootEnv });
}

// Fail fast if required environment variables are missing or invalid
const config = validateEnv(process.env);

// Connect to MongoDB cluster
await mongoose.connect(config.MONGODB_URI);
console.log(`[ChronosAI Database] Connected to MongoDB at ${config.MONGODB_URI.replace(/\/\/[^@]+@/, '//***@')}`);

const app = createApp(config);

const server = app.listen(config.PORT, () => {
  console.log(`[ChronosAI Gateway] Running on port ${config.PORT} in ${config.NODE_ENV} mode`);
  console.log(`[ChronosAI Gateway] Health check available at http://localhost:${config.PORT}/health`);
});

const shutdown = async () => {
  console.log('[ChronosAI Gateway] Shutdown signal received: closing connections');
  server.close(async () => {
    await mongoose.disconnect();
    console.log('[ChronosAI Gateway] HTTP server and MongoDB connection closed');
    process.exit(0);
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { app, server };
