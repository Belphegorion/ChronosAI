import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { EnvConfig } from '@chronosai/shared-types';

describe('Express Health Endpoint', () => {
  const mockConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5001,
    MONGODB_URI: 'mongodb://localhost:27017/chronosai_test',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-jwt-access-secret-minimum-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-jwt-refresh-secret-minimum-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(mockConfig);

  it('GET /health returns 200 OK and healthy status', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.version).toBe('2.0.0');
    expect(res.body.services.server).toBe('healthy');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('GET / returns 200 OK and basic service descriptor', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('ChronosAI API Gateway');
  });

  it('GET /non-existent returns 404 RFC 7807 problem details', async () => {
    const res = await request(app).get('/non-existent');
    expect(res.status).toBe(404);
    expect(res.body.status).toBe(404);
    expect(res.body.title).toBe('Resource Not Found');
  });
});
