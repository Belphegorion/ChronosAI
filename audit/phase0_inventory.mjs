import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { validateEnv, EnvConfigSchema } from '../packages/shared-types/dist/index.js';
import { createApp } from '../apps/server/dist/app.js';
import { buildOpenApiSpec } from '../apps/server/dist/docs/openapi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(rootDir, '.env') });

const config = validateEnv({
  NODE_ENV: 'test',
  PORT: 5055,
  MONGODB_URI: 'mongodb://localhost:27017/chronosai_audit_inventory',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'audit-inventory-access-secret-minimum-32-chars',
  JWT_REFRESH_SECRET: 'audit-inventory-refresh-secret-minimum-32-chars',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
});

const app = createApp(config);

function normalizeExpressPath(regexpSource) {
  if (!regexpSource || regexpSource === '^\\/?$' || regexpSource === '^\\/?(?=\\/|$)') return '';
  return regexpSource
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\//g, '/')
    .replace(/\(\?:\(\[\^\\\/\]\+\?\)\)/g, ':param')
    .replace(/\?$/, '');
}

function extractRoutes(stack, prefix = '') {
  const routes = [];
  for (const layer of stack || []) {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods || {})
        .filter((m) => layer.route.methods[m])
        .map((m) => m.toUpperCase());
      const fullPath = (prefix + (layer.route.path === '/' ? '' : layer.route.path)) || '/';
      const mwNames = (layer.route.stack || []).map((s) => s.name).filter((n) => n && n !== '<anonymous>');
      for (const method of methods) {
        routes.push({ method, path: fullPath.replace(/\/+/g, '/'), middlewares: mwNames });
      }
    } else if (layer.name === 'router' && (layer.handle?.stack || layer.stack)) {
      let mount = '';
      if (typeof layer.path === 'string') {
        mount = layer.path;
      } else if (layer.regexp) {
        mount = normalizeExpressPath(layer.regexp.source);
      }
      routes.push(...extractRoutes(layer.handle?.stack || layer.stack, `${prefix}${mount}`));
    }
  }
  return routes;
}

const rootStack = app._router?.stack || [];
const rawRoutes = extractRoutes(rootStack);

// Deduplicate exact method+path
const seen = new Set();
const allRoutes = [];
for (const r of rawRoutes) {
  const k = `${r.method} ${r.path}`;
  if (!seen.has(k)) {
    seen.add(k);
    allRoutes.push(r);
  }
}

// Group canonical v1 vs unversioned aliases vs top-level
const v1Routes = allRoutes.filter((r) => r.path.startsWith('/api/v1/'));
const aliasRoutes = allRoutes.filter((r) => r.path.startsWith('/api/') && !r.path.startsWith('/api/v1/'));
const topRoutes = allRoutes.filter((r) => !r.path.startsWith('/api/'));

// Compare against OpenAPI spec paths
const spec = buildOpenApiSpec('/api/v1');
const openApiPairs = new Set();
for (const [p, methodsObj] of Object.entries(spec.paths || {})) {
  for (const m of Object.keys(methodsObj)) {
    const normParam = p.replace(/\{[^}]+\}/g, ':param');
    openApiPairs.add(`${m.toUpperCase()} /api/v1${normParam}`);
  }
}

const expressV1Pairs = new Set(v1Routes.map((r) => `${r.method} ${r.path.replace(/:[^/]+/g, ':param')}`));
const missingInOpenApi = [...expressV1Pairs].filter((x) => !openApiPairs.has(x)).sort();
const openApiNotInExpress = [...openApiPairs].filter((x) => !expressV1Pairs.has(x)).sort();

// EnvConfig vs .env.example diff
const envExampleText = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
const documentedEnvKeys = new Set(
  envExampleText
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^#\s*/, ''))
    .filter((l) => /^[A-Z][A-Z0-9_]+=/.test(l))
    .map((l) => l.split('=')[0])
);
const schemaEnvKeys = Object.keys(EnvConfigSchema.shape);
const undocumentedEnvKeys = schemaEnvKeys.filter((k) => !documentedEnvKeys.has(k));

const report = {
  totalExpressRoutes: allRoutes.length,
  v1RouteCount: v1Routes.length,
  unversionedAliasCount: aliasRoutes.length,
  topLevelRouteCount: topRoutes.length,
  openApiPathMethodCount: openApiPairs.size,
  missingInOpenApiCount: missingInOpenApi.length,
  missingInOpenApi,
  openApiNotInExpress,
  schemaEnvKeys,
  undocumentedInEnvExample: undocumentedEnvKeys,
  v1Routes: v1Routes.map((r) => `${r.method} ${r.path}`),
  topRoutes: topRoutes.map((r) => `${r.method} ${r.path}`),
};

fs.mkdirSync(path.join(rootDir, 'audit', 'out'), { recursive: true });
fs.writeFileSync(path.join(rootDir, 'audit', 'out', 'phase0_inventory.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  totalExpressRoutes: report.totalExpressRoutes,
  v1RouteCount: report.v1RouteCount,
  openApiPathMethodCount: report.openApiPathMethodCount,
  missingInOpenApiCount: report.missingInOpenApiCount,
  openApiNotInExpressCount: report.openApiNotInExpress.length,
  undocumentedInEnvExample: report.undocumentedInEnvExample,
}, null, 2));
