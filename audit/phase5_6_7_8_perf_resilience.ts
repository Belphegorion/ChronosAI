import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { fileURLToPath } from 'node:url';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../apps/server/src/app.js';
import { seedAuditDatasets, AUDIT_MONGODB_URI } from './seed_datasets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function percentile(sorted: number[], p: number) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx] * 100) / 100;
}

async function runLoadLevel(
  name: string,
  concurrency: number,
  totalRequests: number,
  fn: (idx: number) => Promise<{ status: number; ms: number }>
) {
  const latencies: number[] = [];
  const statusCounts: Record<number, number> = {};
  let nextIdx = 0;
  const tStart = performance.now();

  const workers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const i = nextIdx++;
      if (i >= totalRequests) break;
      try {
        const res = await fn(i);
        latencies.push(res.ms);
        statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
      } catch {
        statusCounts[0] = (statusCounts[0] || 0) + 1;
      }
    }
  });
  await Promise.all(workers);
  const elapsedSec = (performance.now() - tStart) / 1000;
  latencies.sort((a, b) => a - b);
  return {
    name,
    concurrency,
    totalRequests,
    elapsedSec: Math.round(elapsedSec * 100) / 100,
    rps: Math.round((totalRequests / Math.max(0.001, elapsedSec)) * 10) / 10,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    statusCounts,
  };
}

const config: EnvConfig = {
  NODE_ENV: 'production',
  PORT: 5060,
  MONGODB_URI: AUDIT_MONGODB_URI,
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'audit-access-secret-minimum-32-characters-01',
  JWT_REFRESH_SECRET: 'audit-refresh-secret-minimum-32-characters-02',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
  IMPORT_RETENTION_DAYS: 90,
  LEAVE_STORAGE_PROVIDER: 'local',
  LEAVE_STORAGE_DIR: path.join(rootDir, 'audit', 'out', 'tmp_leave_uploads'),
  ENABLE_DNS_MX_CHECK: false,
};

await mongoose.connect(AUDIT_MONGODB_URI);
const { tenantA } = await seedAuditDatasets(AUDIT_MONGODB_URI);

const app = createApp(config, undefined, {
  authMaxRequests: 100000,
  inviteMaxRequests: 100000,
  importMaxRequests: 100000,
  aiAssistMaxRequests: 100000,
  solverJobMaxRequests: 100000,
});

const server = app.listen(0, '127.0.0.1');
await new Promise<void>((r) => server.once('listening', r));
const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

const adminJwt = jwt.sign(
  { ...tenantA.adminTokenPayload, institutionId: tenantA.institutionId, role: 'ADMIN', emailVerified: true, tokenVersion: 0 },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);
const teacherJwt = jwt.sign(
  { ...tenantA.teacherTokenPayload, institutionId: tenantA.institutionId, role: 'TEACHER', emailVerified: true, tokenVersion: 0 },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);

const report: Record<string, any> = {};

// =========================================================================
// PHASE 5: LOAD PROFILING & EVENT LOOP RESPONSIVENESS
// =========================================================================
const eld = monitorEventLoopDelay({ resolution: 10 });
eld.enable();

async function timedFetch(urlPath: string, opts?: RequestInit) {
  const t0 = performance.now();
  const r = await fetch(`${baseUrl}${urlPath}`, opts);
  await r.arrayBuffer();
  return { status: r.status, ms: performance.now() - t0 };
}

const loadResults: any[] = [];
for (const conc of [5, 20, 40]) {
  loadResults.push(
    await runLoadLevel('login', conc, conc * 2, () =>
      timedFetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: tenantA.teacherTokenPayload.email, password: 'AuditPassphrase#2026!' }),
      })
    )
  );
  loadResults.push(
    await runLoadLevel('teacher_schedule_14d', conc, conc * 5, () =>
      timedFetch('/api/v1/teacher/me/timetable?from=2026-08-01&to=2026-08-14', {
        headers: { Authorization: `Bearer ${teacherJwt}` },
      })
    )
  );
  loadResults.push(
    await runLoadLevel('calendar_year_365d', conc, conc * 3, () =>
      timedFetch('/api/v1/calendar/range?from=2026-07-01&to=2027-06-30', {
        headers: { Authorization: `Bearer ${adminJwt}` },
      })
    )
  );
}

// Non-blocking event loop check while triggering 2 async solver jobs simultaneously
const loopBeforeP99 = Math.round(eld.percentile(99) / 1e6 * 100) / 100;
const [jobRes1, schedDuringSolve] = await Promise.all([
  timedFetch('/api/v1/timetables/jobs', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ academicYear: '2026-27', term: 'ODD', timeLimitSeconds: 5 }),
  }),
  runLoadLevel('schedule_during_solve', 10, 30, () =>
    timedFetch('/api/v1/teacher/me/bootstrap', { headers: { Authorization: `Bearer ${teacherJwt}` } })
  ),
]);
const loopDuringSolveP99 = Math.round(eld.percentile(99) / 1e6 * 100) / 100;

// Bounded Soak Test (20 seconds sustained mixed traffic; exact duration disclosed)
const soakStartRssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
const soakEndAt = Date.now() + 20_000;
let soakCount = 0;
let soakErrors = 0;
while (Date.now() < soakEndAt) {
  const batch = await Promise.all([
    timedFetch('/api/v1/teacher/me/bootstrap', { headers: { Authorization: `Bearer ${teacherJwt}` } }),
    timedFetch('/api/v1/leave/me/requests', { headers: { Authorization: `Bearer ${teacherJwt}` } }),
    timedFetch('/api/v1/calendar/teaching-summary', { headers: { Authorization: `Bearer ${adminJwt}` } }),
  ]);
  for (const r of batch) {
    soakCount += 1;
    if (r.status >= 500) soakErrors += 1;
  }
}
const soakEndRssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
eld.disable();

report.phase5LoadAndSoak = {
  loadLevels: loadResults,
  asyncJobDuringLoadStatus: jobRes1.status,
  schedDuringSolve,
  eventLoopDelayP99Ms: { baseline: loopBeforeP99, duringSolve: loopDuringSolveP99 },
  boundedSoak20s: {
    durationSeconds: 20,
    totalRequests: soakCount,
    errors5xx: soakErrors,
    rssStartMb: soakStartRssMb,
    rssEndMb: soakEndRssMb,
    rssDeltaMb: Math.round((soakEndRssMb - soakStartRssMb) * 10) / 10,
  },
};

server.close();

// =========================================================================
// PHASE 6: RELIABILITY & RESILIENCE (UNREACHABLE SOLVER, DB DROP, SIGTERM, FAIL-FAST)
// =========================================================================
const chaosResults: Record<string, any> = {};

// 6a. Unreachable solver on synchronous & async solve
const badSolverApp = createApp({ ...config, SOLVER_URL: 'http://127.0.0.1:59999' });
const srvBadSolver = badSolverApp.listen(0, '127.0.0.1');
await new Promise<void>((r) => srvBadSolver.once('listening', r));
const badUrl = `http://127.0.0.1:${(srvBadSolver.address() as any).port}`;
const rBadSync = await fetch(`${badUrl}/api/v1/timetables/solve`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ academicYear: '2026-27', term: 'ODD', timeLimitSeconds: 5 }),
});
chaosResults.unreachableSolverSync = { status: rBadSync.status, body: await rBadSync.json().catch(() => null) };
srvBadSolver.close();

// 6b. Database disconnection -> /health & /health?ready=true behavior
await mongoose.disconnect();
const rHealthDbDown = await fetch(`${baseUrl}/health?ready=true`).catch(() => null);
// Wait server was closed, spin quick temp server while DB is disconnected:
const dbDownApp = createApp(config);
const srvDbDown = dbDownApp.listen(0, '127.0.0.1');
await new Promise<void>((r) => srvDbDown.once('listening', r));
const dbDownUrl = `http://127.0.0.1:${(srvDbDown.address() as any).port}`;
const rReadyDown = await fetch(`${dbDownUrl}/health?ready=true`);
const rApiDown = await fetch(`${dbDownUrl}/api/v1/auth/institution-preview?code=AUDIT-A`);
chaosResults.dbDisconnected = {
  readyStatus: rReadyDown.status,
  readyBody: await rReadyDown.json().catch(() => null),
  apiStatusWhenDbDown: rApiDown.status,
};
srvDbDown.close();

// 6c. Startup fail-fast check (missing JWT_ACCESS_SECRET)
let failFastExitCode: number | null = null;
let failFastOutput = '';
try {
  execSync('node apps/server/dist/index.js', {
    cwd: rootDir,
    env: { ...process.env, PORT: '5061', JWT_ACCESS_SECRET: 'short', MONGODB_URI: AUDIT_MONGODB_URI },
    timeout: 8000,
    stdio: 'pipe',
  });
} catch (err: any) {
  failFastExitCode = err?.status ?? 1;
  failFastOutput = (err?.stderr?.toString() || err?.stdout?.toString() || '').slice(0, 300);
}
chaosResults.startupFailFastShortJwtSecret = { exitCode: failFastExitCode, outputSnippet: failFastOutput };

// 6d. Graceful SIGTERM shutdown test on real dist/index.js process
const sigProc = spawn('node', ['apps/server/dist/index.js'], {
  cwd: rootDir,
  env: {
    ...process.env,
    PORT: '5062',
    NODE_ENV: 'production',
    MONGODB_URI: AUDIT_MONGODB_URI,
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: config.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: config.JWT_REFRESH_SECRET,
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let sigLogs = '';
sigProc.stdout.on('data', (d) => { sigLogs += d.toString(); });
sigProc.stderr.on('data', (d) => { sigLogs += d.toString(); });
let booted = false;
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 250));
  const ok = await fetch('http://127.0.0.1:5062/health').then((r) => r.ok).catch(() => false);
  if (ok) { booted = true; break; }
}
const sigExit = await new Promise<{ booted: boolean; code: number | null; signal: string | null }>((resolve) => {
  const killer = setTimeout(() => { sigProc.kill('SIGKILL'); resolve({ booted, code: null, signal: 'TIMEOUT' }); }, 8000);
  sigProc.once('exit', (code, signal) => { clearTimeout(killer); resolve({ booted, code, signal }); });
  sigProc.kill('SIGTERM');
});
chaosResults.sigtermGracefulShutdown = { ...sigExit, logLines: sigLogs.split(/\r?\n/).filter(Boolean).slice(-6) };

report.phase6Resilience = chaosResults;

// =========================================================================
// PHASE 7 & 8: STATIC QUALITY, SWALLOWED CATCHES, TODOS & DOCKER INSPECTION
// =========================================================================
function walkTs(dir: string): string[] {
  const files: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) files.push(...walkTs(full));
    else if (ent.name.endsWith('.ts')) files.push(full);
  }
  return files;
}
const serverSrcFiles = walkTs(path.join(rootDir, 'apps', 'server', 'src'));
let todoCount = 0;
let emptyCatchCount = 0;
let consoleDirectCount = 0;
const todoSamples: string[] = [];
const emptyCatchSamples: string[] = [];
for (const f of serverSrcFiles) {
  const txt = fs.readFileSync(f, 'utf8');
  const rel = path.relative(rootDir, f);
  const lines = txt.split(/\r?\n/);
  lines.forEach((l, idx) => {
    if (/\b(TODO|FIXME|HACK|XXX)\b/.test(l)) {
      todoCount += 1;
      if (todoSamples.length < 10) todoSamples.push(`${rel}:${idx + 1}: ${l.trim()}`);
    }
    if (/console\.(log|warn|error)\(/.test(l) && !rel.endsWith('logger.ts') && !rel.endsWith('index.ts') && !rel.includes('seeds') && !rel.includes('migrations')) {
      consoleDirectCount += 1;
    }
  });
  const emptyMatches = txt.match(/catch\s*(\([^)]*\))?\s*\{\s*\}/g);
  if (emptyMatches) {
    emptyCatchCount += emptyMatches.length;
    if (emptyCatchSamples.length < 10) emptyCatchSamples.push(`${rel} (${emptyMatches.length}x)`);
  }
}

let dockerImages: any = null;
try {
  dockerImages = execSync(
    'docker image ls --format "{{.Repository}}:{{.Tag}}|{{.Size}}" | findstr minorproject',
    { cwd: rootDir, encoding: 'utf8' }
  ).trim().split(/\r?\n/);
} catch {
  dockerImages = 'unavailable';
}

report.phase7And8Static = {
  serverSrcFileCount: serverSrcFiles.length,
  todoCount,
  todoSamples,
  emptyCatchCount,
  emptyCatchSamples,
  directConsoleOutsideLoggerCount: consoleDirectCount,
  dockerImages,
};

fs.writeFileSync(path.join(rootDir, 'audit', 'out', 'phase5_6_7_8_results.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
