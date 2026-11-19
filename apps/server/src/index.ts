import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateEnv } from '@chronosai/shared-types';
import { createApp } from './app.js';

// Load environment variables from .env (cwd or monorepo root)
dotenv.config();
if (!process.env.MONGODB_URI) {
  const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
  dotenv.config({ path: rootEnv });
}

// Fail fast if required environment variables are missing or invalid
const config = validateEnv(process.env);

const app = createApp(config);

const server = app.listen(config.PORT, () => {
  console.log(`[ChronosAI Gateway] Running on port ${config.PORT} in ${config.NODE_ENV} mode`);
  console.log(`[ChronosAI Gateway] Health check available at http://localhost:${config.PORT}/health`);
});

process.on('SIGTERM', () => {
  console.log('[ChronosAI Gateway] SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('[ChronosAI Gateway] HTTP server closed');
  });
});

export { app, server };
