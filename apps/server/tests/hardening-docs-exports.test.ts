import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { EnvConfigSchema, type EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { buildOpenApiSpec } from '../src/docs/openapi.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';
import {
  Institution,
  User,
  Department,
  Program,
  Cohort,
  VenueType,
  Venue,
  Educator,
  Course,
  Timetable,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..', '..');

function extractExpressV1Routes(app: any): Set<string> {
  const normalizeMount = (regexpSource: string) => {
    if (!regexpSource || regexpSource === '^\\/?$' || regexpSource === '^\\/?(?=\\/|$)') return '';
    return regexpSource
      .replace(/^\^/, '')
      .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
      .replace(/\(\?=\\\/\|\$\)$/, '')
      .replace(/\\\//g, '/')
      .replace(/\(\?:\(\[\^\\\/\]\+\?\)\)/g, ':param')
      .replace(/\?$/, '');
  };

  const walk = (stack: any[], prefix = ''): Array<{ method: string; path: string }> => {
    const out: Array<{ method: string; path: string }> = [];
    for (const layer of stack || []) {
      if (layer.route) {
        const methods = Object.keys(layer.route.methods || {})
          .filter((m) => layer.route.methods[m])
          .map((m) => m.toUpperCase());
        const fullPath = (prefix + (layer.route.path === '/' ? '' : layer.route.path)) || '/';
        for (const method of methods) {
          out.push({ method, path: fullPath.replace(/\/+/g, '/') });
        }
      } else if (layer.name === 'router' && (layer.handle?.stack || layer.stack)) {
        const mount =
          typeof layer.path === 'string'
            ? layer.path
            : layer.regexp
              ? normalizeMount(layer.regexp.source)
              : '';
        out.push(...walk(layer.handle?.stack || layer.stack, `${prefix}${mount}`));
      }
    }
    return out;
  };

  const routes = walk(app._router?.stack || []);
  return new Set(
    routes
      .filter((r) => r.path.startsWith('/api/v1/'))
      .map((r) => `${r.method} ${r.path.replace(/:[^/]+/g, ':param')}`)
  );
}

describe('BE-15, BE-16, BE-17, BE-18: Docs Sync, Image Bounds, Default Published Exports & Hygiene', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5039,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_hardening_docs_exports',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-hardening-docs-exports-access-secret-32c',
    JWT_REFRESH_SECRET: 'test-hardening-docs-exports-refresh-secret-32c',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institution: any;
  let adminToken: string;
  let timetableDraft: any;
  let timetablePublishedOld: any;
  let timetablePublishedLatest: any;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();

    institution = await Institution.create({
      name: 'Hardening Test University',
      code: 'HTU',
      slug: 'htu',
      timezone: 'Asia/Kolkata',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 3, minutes: 45, label: 'Lunch' }],
      },
    });

    const admin = await User.create({
      institutionId: institution._id,
      email: 'admin@htu.edu',
      passwordHash: 'hash-admin',
      name: 'HTU Admin',
      role: 'ADMIN',
      emailVerified: true,
    });

    adminToken = signAccessToken(
      {
        userId: admin._id.toString(),
        institutionId: institution._id.toString(),
        role: 'ADMIN',
      },
      testConfig.JWT_ACCESS_SECRET
    );

    const dept = await Department.create({
      institutionId: institution._id,
      name: 'Computer Science',
      code: 'CSE',
    });
    const prog = await Program.create({
      institutionId: institution._id,
      departmentId: dept._id,
      name: 'B.Tech CSE',
      code: 'BT-CSE',
    });
    const cohort = await Cohort.create({
      institutionId: institution._id,
      programId: prog._id,
      departmentId: dept._id,
      code: 'CSE-1A',
      name: 'CSE 1A',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 60,
    });
    const vType = await VenueType.create({
      institutionId: institution._id,
      code: 'CLASS',
      name: 'Classroom',
      isSpecialized: false,
    });
    const venue = await Venue.create({
      institutionId: institution._id,
      venueTypeId: vType._id,
      name: 'Room 101',
      code: 'R101',
      building: 'Main',
      capacity: 70,
    });
    const educator = await Educator.create({
      institutionId: institution._id,
      departmentId: dept._id,
      name: 'Dr. Ada Lovelace',
      email: 'ada@htu.edu',
      employeeCode: 'FAC-101',
      designation: 'Professor',
      maxWeeklyHours: 16,
    });
    const course = await Course.create({
      institutionId: institution._id,
      departmentId: dept._id,
      code: 'CS101',
      name: 'Foundations of Computing',
      credits: 4,
    });

    timetableDraft = await Timetable.create({
      institutionId: institution._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'DRAFT',
      version: 3,
      sessions: [],
    });

    timetablePublishedOld = await Timetable.create({
      institutionId: institution._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 1,
      publishedAt: new Date('2026-08-01T10:00:00Z'),
      sessions: [
        {
          courseId: course._id,
          cohortId: cohort._id,
          educatorId: educator._id,
          venueId: venue._id,
          day: 1,
          slot: 0,
          duration: 1,
          sessionType: 'LECTURE',
        },
      ],
    });

    timetablePublishedLatest = await Timetable.create({
      institutionId: institution._id,
      academicYear: '2026-2027',
      term: 'ODD',
      status: 'PUBLISHED',
      version: 2,
      publishedAt: new Date('2026-08-10T10:00:00Z'),
      sessions: [
        {
          courseId: course._id,
          cohortId: cohort._id,
          educatorId: educator._id,
          venueId: venue._id,
          day: 2,
          slot: 1,
          duration: 1,
          sessionType: 'LECTURE',
        },
      ],
    });
  });

  describe('BE-16: Image Dimension Bounds & Solver/Server Packaging', () => {
    it('rejects raster logos exceeding 2048x2048 pixels (including 4000x4000 PNG bomb) and accepts <= 2048px', async () => {
      const bombPng = await sharp({
        create: { width: 4000, height: 4000, channels: 3, background: '#112233' },
      })
        .png()
        .toBuffer();

      const res4000 = await request(app)
        .patch('/api/v1/institution')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ logoUrl: `data:image/png;base64,${bombPng.toString('base64')}` });
      expect([400, 422]).toContain(res4000.status);
      expect(JSON.stringify(res4000.body)).toContain('2048');

      const edgeOverPng = await sharp({
        create: { width: 2049, height: 16, channels: 3, background: '#112233' },
      })
        .png()
        .toBuffer();

      const res2049 = await request(app)
        .patch('/api/v1/institution')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ logoUrl: `data:image/png;base64,${edgeOverPng.toString('base64')}` });
      expect([400, 422]).toContain(res2049.status);

      const okPng = await sharp({
        create: { width: 512, height: 512, channels: 3, background: '#112233' },
      })
        .png()
        .toBuffer();

      const resOk = await request(app)
        .patch('/api/v1/institution')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ logoUrl: `data:image/png;base64,${okPng.toString('base64')}` });
      expect(resOk.status).toBe(200);
    });

    it('pins psutil in solver requirements.lock and scopes server Dockerfile away from apps/mobile', () => {
      const lockText = fs.readFileSync(path.join(rootDir, 'apps', 'solver', 'requirements.lock'), 'utf8');
      expect(lockText).toMatch(/^psutil==/m);

      const serverDockerfile = fs.readFileSync(path.join(rootDir, 'apps', 'server', 'Dockerfile'), 'utf8');
      expect(serverDockerfile).toContain('--workspace=@chronosai/server');
      expect(serverDockerfile).not.toContain('COPY apps/mobile/package');
    });
  });

  describe('BE-17: Default Active Published Timetable on /api/v1/exports/*', () => {
    it('defaults to the latest PUBLISHED timetable when ?timetableId is omitted across PDF, XLSX, CSV, and JSON', async () => {
      const [pdfRes, xlsxRes, excelRes, csvRes, jsonRes] = await Promise.all([
        request(app).get('/api/v1/exports/pdf/wall-charts').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/exports/xlsx/master').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/exports/excel/master').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/exports/csv/master').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/exports/json').set('Authorization', `Bearer ${adminToken}`),
      ]);

      expect(pdfRes.status).toBe(200);
      expect(xlsxRes.status).toBe(200);
      expect(excelRes.status).toBe(200);
      expect(csvRes.status).toBe(200);
      expect(jsonRes.status).toBe(200);
      expect(jsonRes.body.timetable.id).toBe(timetablePublishedLatest._id.toString());
      expect(jsonRes.body.timetable.id).not.toBe(timetablePublishedOld._id.toString());
      expect(jsonRes.body.timetable.id).not.toBe(timetableDraft._id.toString());
    });

    it('returns 404 when ?timetableId is omitted and no PUBLISHED timetable exists', async () => {
      await TenantContext.run(institution._id.toString(), async () => {
        await Timetable.updateMany({ institutionId: institution._id }, { $set: { status: 'DRAFT' } });
      });

      const res = await request(app)
        .get('/api/v1/exports/pdf/wall-charts')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(404);
      expect(res.body.title).toContain('No Published Timetable');
    });
  });

  describe('BE-15 & BE-18: OpenAPI Completeness, .env.example Sync & CI/Logger Hygiene', () => {
    it('documents 100% of registered /api/v1/* Express routes in OpenAPI with zero drift', () => {
      const spec = buildOpenApiSpec('/api/v1');
      const openApiPairs = new Set<string>();
      for (const [p, methodsObj] of Object.entries(spec.paths || {})) {
        for (const m of Object.keys(methodsObj as Record<string, unknown>)) {
          const normParam = p.replace(/\{[^}]+\}/g, ':param');
          openApiPairs.add(`${m.toUpperCase()} /api/v1${normParam}`);
        }
      }

      const expressV1Pairs = extractExpressV1Routes(app);
      const missingInOpenApi = [...expressV1Pairs].filter((x) => !openApiPairs.has(x)).sort();
      const openApiNotInExpress = [...openApiPairs].filter((x) => !expressV1Pairs.has(x)).sort();

      expect(missingInOpenApi).toEqual([]);
      expect(openApiNotInExpress).toEqual([]);
    });

    it('documents every EnvConfigSchema variable in .env.example', () => {
      const envExampleText = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
      const documentedKeys = new Set(
        envExampleText
          .split(/\r?\n/)
          .map((l) => l.trim().replace(/^#\s*/, ''))
          .filter((l) => /^[A-Z][A-Z0-9_]+=/.test(l))
          .map((l) => l.split('=')[0])
      );
      const schemaKeys = Object.keys(EnvConfigSchema.shape);
      const undocumented = schemaKeys.filter((k) => !documentedKeys.has(k));
      expect(undocumented).toEqual([]);
    });

    it('provides CI workflow with test/audit/trivy gates and zero direct console.* calls in runtime server code', () => {
      const ciPath = path.join(rootDir, '.github', 'workflows', 'ci.yml');
      expect(fs.existsSync(ciPath)).toBe(true);
      const ciText = fs.readFileSync(ciPath, 'utf8');
      expect(ciText).toContain('npm audit');
      expect(ciText).toContain('pip-audit');
      expect(ciText).toContain('trivy-action');

      const srcRoot = path.join(rootDir, 'apps', 'server', 'src');
      const offendingFiles: string[] = [];
      const scanDir = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'seeds' || entry.name === 'migrations') continue;
            scanDir(full);
          } else if (entry.name.endsWith('.ts')) {
            const rel = path.relative(srcRoot, full).replace(/\\/g, '/');
            if (rel === 'utils/logger.ts') continue;
            const text = fs.readFileSync(full, 'utf8');
            if (/\bconsole\.(log|warn|error|info|debug)\s*\(/.test(text)) {
              offendingFiles.push(rel);
            }
          }
        }
      };
      scanDir(srcRoot);
      expect(offendingFiles).toEqual([]);
    });
  });
});
