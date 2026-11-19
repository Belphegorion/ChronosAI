import { describe, it, expect } from 'vitest';
import request from 'supertest';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { authenticate, requireRole, requireDepartmentScope } from '../src/middleware/auth.js';
import { signAccessToken } from '../src/utils/crypto.js';

describe('RBAC & Role Escalation Prevention Suite', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5004,
    MONGODB_URI: 'mongodb://localhost:27017/chronosai_test_rbac',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'rbac-test-jwt-access-secret-32-chars-long!',
    JWT_REFRESH_SECRET: 'rbac-test-jwt-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig, (expressApp) => {
    // Admin-only route
    expressApp.get(
      '/api/test/admin-only',
      authenticate(testConfig),
      requireRole('ADMIN'),
      (_req, res) => {
        res.status(200).json({ access: 'granted', area: 'admin' });
      }
    );

    // Coordinator or Admin route
    expressApp.get(
      '/api/test/planning',
      authenticate(testConfig),
      requireRole('ADMIN', 'COORDINATOR'),
      (_req, res) => {
        res.status(200).json({ access: 'granted', area: 'planning' });
      }
    );

    // HOD department-scoped route
    expressApp.post(
      '/api/test/department/:departmentId/rules',
      authenticate(testConfig),
      requireRole('HOD', 'ADMIN'),
      requireDepartmentScope(),
      (req, res) => {
        res.status(200).json({ access: 'granted', department: req.params.departmentId });
      }
    );

    expressApp.get(
      '/api/test/downstream-error',
      authenticate(testConfig),
      () => {
        throw new Error('Downstream synchronous failure');
      }
    );
  });

  const institutionId = '673f1a0e89b1c2002';
  const cseDeptId = '673f1a0e89b1c2010';
  const eceDeptId = '673f1a0e89b1c2020';

  const adminToken = signAccessToken(
    { userId: 'user-admin', institutionId, role: 'ADMIN' },
    testConfig.JWT_ACCESS_SECRET
  );

  const coordinatorToken = signAccessToken(
    { userId: 'user-coordinator', institutionId, role: 'COORDINATOR' },
    testConfig.JWT_ACCESS_SECRET
  );

  const viewerToken = signAccessToken(
    { userId: 'user-viewer', institutionId, role: 'VIEWER' },
    testConfig.JWT_ACCESS_SECRET
  );

  const hodCseToken = signAccessToken(
    { userId: 'user-hod-cse', institutionId, role: 'HOD', departmentId: cseDeptId },
    testConfig.JWT_ACCESS_SECRET
  );

  const hodNoDeptToken = signAccessToken(
    { userId: 'user-hod-no-dept', institutionId, role: 'HOD' },
    testConfig.JWT_ACCESS_SECRET
  );

  describe('Route Privilege Enforcements', () => {
    it('grants ADMIN access to admin-only route', async () => {
      const res = await request(app)
        .get('/api/test/admin-only')
        .set('Cookie', [`accessToken=${adminToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.access).toBe('granted');
    });

    it('rejects COORDINATOR attempting to access admin-only route (asserts 403 Forbidden)', async () => {
      const res = await request(app)
        .get('/api/test/admin-only')
        .set('Cookie', [`accessToken=${coordinatorToken}`]);

      expect(res.status).toBe(403);
      expect(res.body.title).toBe('Forbidden');
      expect(res.body.detail).toContain("lacks permission");
    });

    it('rejects VIEWER attempting to access admin-only route (asserts 403 Forbidden)', async () => {
      const res = await request(app)
        .get('/api/test/admin-only')
        .set('Cookie', [`accessToken=${viewerToken}`]);

      expect(res.status).toBe(403);
      expect(res.body.title).toBe('Forbidden');
    });

    it('grants COORDINATOR access to planning route', async () => {
      const res = await request(app)
        .get('/api/test/planning')
        .set('Cookie', [`accessToken=${coordinatorToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.area).toBe('planning');
    });

    it('rejects VIEWER attempting to access planning route (asserts 403 Forbidden)', async () => {
      const res = await request(app)
        .get('/api/test/planning')
        .set('Cookie', [`accessToken=${viewerToken}`]);

      expect(res.status).toBe(403);
      expect(res.body.title).toBe('Forbidden');
    });
  });

  describe('HOD Department Scoping', () => {
    it('allows HOD to mutate resources within their own assigned department', async () => {
      const res = await request(app)
        .post(`/api/test/department/${cseDeptId}/rules`)
        .set('Cookie', [`accessToken=${hodCseToken}`])
        .send({ maxDailyHours: 6 });

      expect(res.status).toBe(200);
      expect(res.body.department).toBe(cseDeptId);
    });

    it('blocks HOD from managing or mutating foreign department resources (asserts 403 Forbidden)', async () => {
      const res = await request(app)
        .post(`/api/test/department/${eceDeptId}/rules`)
        .set('Cookie', [`accessToken=${hodCseToken}`])
        .send({ maxDailyHours: 4 });

      expect(res.status).toBe(403);
      expect(res.body.title).toBe('Forbidden');
      expect(res.body.detail).toContain('outside their designated department');
    });

    it('allows global ADMIN to manage any department', async () => {
      const res = await request(app)
        .post(`/api/test/department/${eceDeptId}/rules`)
        .set('Cookie', [`accessToken=${adminToken}`])
        .send({ maxDailyHours: 4 });

      expect(res.status).toBe(200);
      expect(res.body.department).toBe(eceDeptId);
    });

    it('blocks HOD with no assigned department from accessing department-scoped route (asserts 403 Forbidden)', async () => {
      const res = await request(app)
        .post(`/api/test/department/${cseDeptId}/rules`)
        .set('Cookie', [`accessToken=${hodNoDeptToken}`])
        .send({ maxDailyHours: 4 });

      expect(res.status).toBe(403);
      expect(res.body.title).toBe('Forbidden');
      expect(res.body.detail).toContain('no designated department assigned');
    });
  });

  describe('Unauthenticated Access and Error Propagation', () => {
    it('rejects requests without token (asserts 401 Unauthorized)', async () => {
      const res = await request(app).get('/api/test/admin-only');
      expect(res.status).toBe(401);
      expect(res.body.title).toBe('Unauthorized');
    });

    it('rejects tampered or forged tokens (asserts 401 Unauthorized)', async () => {
      const tamperedToken = adminToken.slice(0, -6) + 'abcdef';
      const res = await request(app)
        .get('/api/test/admin-only')
        .set('Cookie', [`accessToken=${tamperedToken}`]);

      expect(res.status).toBe(401);
    });

    it('propagates downstream synchronous controller errors as 500 without masking as 401', async () => {
      const res = await request(app)
        .get('/api/test/downstream-error')
        .set('Cookie', [`accessToken=${adminToken}`]);

      expect(res.status).toBe(500);
      expect(res.body.status).toBe(500);
      expect(res.body.detail).toContain('Downstream synchronous failure');
    });
  });
});
