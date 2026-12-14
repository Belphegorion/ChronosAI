import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { EnvConfig } from '@chronosai/shared-types';
import { signAccessToken } from '../src/utils/crypto.js';
import { recordCalendarQueryMetric, recordImportMetric, recordLoginFailureMetric } from '../src/utils/metrics.js';

describe('Express Health Endpoint', () => {
  const mockConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5001,
    MONGODB_URI: 'mongodb://localhost:27017/asquare_test',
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
    expect(res.body.name).toBe('Asquare (A²) API Gateway');
  });

  it('GET /non-existent returns 404 RFC 7807 problem details', async () => {
    const res = await request(app).get('/non-existent');
    expect(res.status).toBe(404);
    expect(res.body.type).toBe('https://asquare.internal/errors/not-found');
    expect(res.body.title).toBe('Resource Not Found');
    expect(res.body.status).toBe(404);
    expect(res.body.detail).toBe('Cannot GET /non-existent');
    expect(res.body.instance).toBe('/non-existent');
  });

  it('enforces Helmet security headers', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-dns-prefetch-control']).toBe('off');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toBeDefined();
  });

  it('enforces strict CORS with allowed client origin and credentials', async () => {
    const res = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('serves OpenAPI 3.0.3 JSON spec with examples and HTML reference at /api/docs', async () => {
    const jsonRes = await request(app).get('/api/v1/docs/openapi.json');
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.body.openapi).toBe('3.0.3');
    expect(jsonRes.body.paths['/calendar/range']).toBeDefined();
    expect(jsonRes.body.paths['/import/timetable/sessions']).toBeDefined();
    expect(jsonRes.body.paths['/teachers/provision']).toBeDefined();
    expect(jsonRes.body.paths['/teacher/me/timetable']).toBeDefined();

    const htmlRes = await request(app).get('/api/docs');
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.text).toContain('Asquare (A²) OpenAPI');
  });

  it('requires ADMIN authentication for /api/v1/metrics and returns operational counters', async () => {
    const unauth = await request(app).get('/api/v1/metrics');
    expect(unauth.status).toBe(401);

    const teacherToken = signAccessToken(
      { userId: 'u_t1', institutionId: 'inst_1', role: 'TEACHER', emailVerified: true },
      mockConfig.JWT_ACCESS_SECRET
    );
    const forbidden = await request(app)
      .get('/api/v1/metrics')
      .set('Cookie', [`accessToken=${teacherToken}`]);
    expect(forbidden.status).toBe(403);

    recordImportMetric(42.5, true);
    recordCalendarQueryMetric(12.3, false);
    recordLoginFailureMetric(false);

    const adminToken = signAccessToken(
      { userId: 'u_a1', institutionId: 'inst_1', role: 'ADMIN', emailVerified: true },
      mockConfig.JWT_ACCESS_SECRET
    );
    const ok = await request(app)
      .get('/api/v1/metrics')
      .set('Cookie', [`accessToken=${adminToken}`]);
    expect(ok.status).toBe(200);
    expect(ok.body.import.successes).toBeGreaterThanOrEqual(1);
    expect(ok.body.calendarQuery.cacheMisses).toBeGreaterThanOrEqual(1);
    expect(ok.body.auth.loginFailures).toBeGreaterThanOrEqual(1);
  });
});
