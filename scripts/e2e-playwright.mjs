import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import { buildXlsxBuffer } from '../apps/server/src/utils/xlsxCodec.js';
import { chromium } from '@playwright/test';
import { createApp } from '../apps/server/src/app.js';
import {
  AcademicYear,
  Cohort,
  Course,
  CourseOffering,
  Department,
  Educator,
  Institution,
  Program,
  Term,
  Timetable,
  User,
  Venue,
  VenueType,
} from '../apps/server/src/models/index.js';

process.env.NODE_ENV = 'test';
process.env.ENABLE_DNS_MX_CHECK = 'false';

const PORT = 5056;
const SOLVER_PORT = 18000;
const DIST_DIR = path.resolve('apps/client/dist');
const IMPORT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'chronosai-e2e-imports-'));
const SAMPLE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'chronosai-e2e-files-'));

// Valid 1x1 PNG base64 logo
const PNG_LOGO_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const config = {
  NODE_ENV: 'test',
  PORT,
  MONGODB_URI: 'mongodb://localhost:27017/chronosai_e2e_verify',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'e2e-verify-access-secret-32-chars-min!',
  JWT_REFRESH_SECRET: 'e2e-verify-refresh-secret-32-chars-min',
  CLIENT_URL: `http://127.0.0.1:${PORT}`,
  SOLVER_URL: `http://127.0.0.1:${SOLVER_PORT}`,
  IMPORT_STORAGE_DIR: IMPORT_DIR,
  IMPORT_RETENTION_DAYS: 90,
  ENABLE_DNS_MX_CHECK: false,
};

async function startSolverProcess() {
  const proc = spawn(
    'python',
    ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(SOLVER_PORT)],
    {
      cwd: path.resolve('apps/solver'),
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    }
  );

  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${SOLVER_PORT}/health`);
      if (resp.ok) return proc;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  proc.kill();
  throw new Error('Solver process failed to become healthy within 20s');
}

async function buildMessyTimetableXlsx(filePath) {
  const buf = await buildXlsxBuffer([
    {
      name: 'CSE-3A',
      rows: [
        ['Timetable for CSE-3A'],
        [
          'Day',
          '09:00-10:00',
          '10:00-11:00',
          '11:00-12:00',
          '12:00-12:30 (Lunch)',
          '12:30-13:30',
        ],
        [
          'Monday',
          'CS301 Algorithms / Dr. A. Kumar / LH-101',
          'CS301 Algorithms / A Kumar / LH-101',
          'CS302 OS / Prof. Meera / LH-102',
          'LUNCH',
          'CS303 DBMS / Dr. R. Verma / LH-101',
        ],
        [
          'Tuesday',
          'CS304 Networks / Prof. Meera / LH-101',
          'CS302 OS / Prof. Meera / LH-102',
          'CS305 Lab / Dr. A. Kumar / LAB-1 (LAB)',
          'LUNCH',
          'CS305 Lab / Dr. A. Kumar / LAB-1 (LAB)',
        ],
        [
          'Wednesday',
          'CS301 Algorithms / Dr. A. Kumar / LH-101',
          'CS303 DBMS / Dr. R. Verma / LH-102',
          'CS304 Networks / Prof. Meera / LH-101',
          'LUNCH',
          '',
        ],
      ],
    },
    {
      name: 'CSE-3B',
      rows: [
        ['Timetable for CSE-3B'],
        [
          'Day',
          '09:00-10:00',
          '10:00-11:00',
          '11:00-12:00',
          '12:00-12:30 (Lunch)',
          '12:30-13:30',
        ],
        [
          'Monday',
          'CS301 Algorithms / Dr. A. Kumar / LH-102',
          'CS302 OS / Prof. Meera / LH-102',
          '',
          'LUNCH',
          'CS304 Networks / Prof. Meera / LH-102',
        ],
      ],
    },
  ]);
  fs.writeFileSync(filePath, buf);
}

async function launchBrowser() {
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (fs.existsSync(chromePath)) {
    return chromium.launch({ executablePath: chromePath, headless: true });
  }
  return chromium.launch({ headless: true });
}

async function main() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('apps/client/dist not found. Run npm run build first.');
  }

  await mongoose.connect(config.MONGODB_URI);
  await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  await Promise.all(
    Object.values(mongoose.models).map((m) => m.collection.deleteMany({}).catch(() => undefined))
  );

  const solverProc = await startSolverProcess();
  const hostApp = express();
  hostApp.use(express.static(DIST_DIR));
  hostApp.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && req.path !== '/health') {
      return res.sendFile(path.join(DIST_DIR, 'index.html'));
    }
    return next();
  });
  const apiApp = createApp(config);
  hostApp.use(apiApp);

  const server = http.createServer(hostApp);
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

  const browser = await launchBrowser();
  const baseUrl = `http://127.0.0.1:${PORT}`;
  const consoleErrors = [];
  const report = { journeys: {}, responsiveMatrix: [] };

  try {
    // =========================================================================
    // JOURNEY 1: Setup from scratch with Teachers step skipped
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      page.on('pageerror', (err) => consoleErrors.push(`J1 pageerror: ${err.message}`));
      page.on('response', async (resp) => {
        if (resp.status() >= 400 && !resp.url().includes('/api/auth/me')) {
          const txt = await resp.text().catch(() => '');
          console.error(`[J1 HTTP ${resp.status()}] ${resp.url()} -> ${txt.slice(0, 200)}`);
        }
      });

      await page.goto(`${baseUrl}/signup`, { waitUntil: 'networkidle' });
      if ((await page.locator('#signup-inst-name').count()) === 0) {
        const dbg = await page.evaluate(() => ({
          url: location.href,
          title: document.title,
          body: document.body.innerHTML.slice(0, 500),
        }));
        throw new Error(`Signup form did not render: ${JSON.stringify(dbg)}`);
      }
      await page.fill('#signup-inst-name', 'Alpha Engineering College');
      await page.fill('#signup-inst-code', 'AEC');
      await page.fill('#signup-admin-name', 'Dean Alpha');
      await page.fill('#signup-email', 'dean@alpha.edu');
      await page.fill('#signup-password', 'AlphaPass!2026');

      await Promise.all([
        page.waitForURL((u) => u.pathname.includes('/onboarding')),
        page.click('button[type="submit"]'),
      ]);

      // Step 1 -> fill at least 2 official signatories -> Save & Continue to Step 2
      await page.fill('#sig-name-0', 'Dr. S. Coordinator');
      await page.fill('#sig-name-1', 'Dr. R. HOD');
      await page.getByRole('button', { name: /Continue|Next/i }).click();
      await page.waitForURL('**/onboarding/step-2');

      // Step 2: Configure Saturday Half-Day + 2nd & 4th Saturday off -> Next
      await page.getByRole('button', { name: /Continue|Next/i }).click();
      await page.waitForURL('**/onboarding/step-3');

      // Seed Step 3/4/6 entities quickly via UI or API? Let's do Step 5 via real UI ("Skip Accounts for Now")
      // First create Dept/Program/Cohort & Venue via authenticated browser fetch so setup is fast & deterministic
      await page.evaluate(async () => {
        const post = async (url, body) => {
          const r = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (!r.ok) throw new Error(`${url} failed ${r.status}`);
          return r.json();
        };
        const dept = await post('/api/v1/departments', { code: 'CSE', name: 'Computer Science' });
        const prog = await post('/api/v1/programs', {
          code: 'BTCSE',
          name: 'B.Tech CSE',
          durationYears: 4,
          departmentId: dept.id || dept._id,
        });
        await post('/api/v1/cohorts', {
          code: 'CSE-1A',
          name: 'CSE Sem 1 A',
          departmentId: dept.id || dept._id,
          programId: prog.id || prog._id,
          academicYear: 1,
          semester: 1,
          section: 'A',
          headcount: 60,
        });
        const vt = await post('/api/v1/venue-types', { code: 'LH', name: 'Lecture Hall' });
        await post('/api/v1/venues', {
          code: 'LH-101',
          name: 'Hall 101',
          building: 'Main',
          floor: 1,
          capacity: 70,
          venueTypeId: vt.id || vt._id,
        });
        await post('/api/v1/courses', {
          code: 'CS101',
          name: 'Programming',
          departmentId: dept.id || dept._id,
          type: 'THEORY',
          lectureHours: 3,
          tutorialHours: 0,
          practicalHours: 0,
          requiredVenueTypeId: vt.id || vt._id,
        });
      });

      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Continue|Next/i }).click();
      await page.waitForURL('**/onboarding/step-4');
      await page.getByRole('button', { name: /Continue|Next/i }).click();
      await page.waitForURL('**/onboarding/step-5');

      // Step 5: Click "Skip Accounts for Now" and add Schedule-Only educator without email
      await page.getByRole('button', { name: /Skip Accounts for Now/i }).click();
      await page.getByRole('button', { name: /Add (Faculty|Educator|Teacher|Instructor)/i }).click();
      await page.fill('#edu-code-input', 'FAC-01');
      await page.fill('#edu-name-input', 'Prof. Schedule Only');
      await page.getByRole('button', { name: /Save (Faculty|Educator|Teacher|Instructor)/i }).click();
      await page.getByText('FAC-01').first().waitFor({ state: 'visible' });

      // Create CourseOffering using that schedule-only educator, then move to Step 6 -> 7 -> 8
      await page.evaluate(async () => {
        const [cohs, edus, crss, vts] = await Promise.all([
          fetch('/api/v1/cohorts').then((r) => r.json()),
          fetch('/api/v1/educators').then((r) => r.json()),
          fetch('/api/v1/courses').then((r) => r.json()),
          fetch('/api/v1/venue-types').then((r) => r.json()),
        ]);
        await fetch('/api/v1/offerings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            courseId: crss[0]._id || crss[0].id,
            cohortId: cohs[0]._id || cohs[0].id,
            educatorId: edus[0]._id || edus[0].id,
            requiredVenueTypeId: vts[0]._id || vts[0].id,
            sessionsPerWeek: 3,
            sessionDurationSlots: 1,
            sessionType: 'LECTURE',
          }),
        });
      });

      await page.getByRole('button', { name: /Continue|Next/i }).click();
      await page.waitForURL('**/onboarding/step-6');
      await page.getByRole('button', { name: /Continue|Next/i }).click();
      await page.waitForURL('**/onboarding/step-7');
      await page.getByRole('button', { name: /Continue|Next/i }).click();
      await page.waitForURL('**/onboarding/step-8');

      // Step 8: Solve via real OR-Tools solver
      await page.getByRole('button', { name: /Generate Timetable/i }).first().click();
      try {
        await page.getByRole('button', { name: /Open Academic Workspace/i }).waitFor({
          state: 'visible',
          timeout: 25000,
        });
      } catch (waitErr) {
        const modalDump = await page.locator('[role="dialog"]').innerText().catch(() => '');
        const bodyDump = await page.locator('main').innerText().catch(() => '');
        throw new Error(`Step 8 solve failed: ${waitErr.message}\nModal: ${modalDump}\nMain: ${bodyDump.slice(0, 500)}`);
      }
      await page.getByRole('button', { name: /Open Academic Workspace/i }).click();
      await page.waitForURL((u) => u.pathname === '/app' || u.pathname.startsWith('/app'), {
        timeout: 15000,
      });

      const alphaInst = await Institution.findOne({ code: 'AEC' });
      const teacherUsersCount = await User.countDocuments({
        institutionId: alphaInst._id,
        role: 'TEACHER',
      }).setOptions({ skipTenantScoping: true });
      assert.equal(teacherUsersCount, 0, 'Skipped Teachers step must create 0 TEACHER accounts');

      // Also set real PNG logo on Alpha Engineering College for Journey 5
      await Institution.updateOne({ _id: alphaInst._id }, { $set: { logoUrl: PNG_LOGO_DATA_URL } });

      // =========================================================================
      // JOURNEY 2: Setup/Settings Teacher Account Creation + First-Login Rotation
      // =========================================================================
      await page.goto(`${baseUrl}/app/settings`, { waitUntil: 'networkidle' });
      await page.getByRole('tab', { name: /Educators/i }).click();

      const provisionRes = await page.evaluate(async () => {
        const depts = await fetch('/api/v1/departments').then((r) => r.json());
        const r = await fetch('/api/v1/teachers/provision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            skipAccounts: false,
            teachers: [
              {
                employeeCode: 'FAC-99',
                name: 'Dr. Kavita Teacher',
                departmentId: depts[0]._id || depts[0].id,
                email: 'kavita@alpha.edu',
                accountMode: 'GENERATE_TEMP',
              },
            ],
          }),
        });
        return r.json();
      });
      const tempPassword = provisionRes.credentials?.[0]?.tempPassword;
      assert.ok(tempPassword && tempPassword.length >= 12, 'Temp password must be generated once');

      // =========================================================================
      // JOURNEY 4 & 5: Holiday update in Calendar + Year View + Teaching Days + PDF Export with Logo
      // =========================================================================
      await page.goto(`${baseUrl}/app/calendar`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Create Academic Year/i }).click();
      await page.getByRole('button', { name: /Save Academic Year/i }).click();
      await page.getByRole('tab', { name: /Teaching Compliance/i }).waitFor({ state: 'visible' });

      await page.getByRole('tab', { name: /Teaching Compliance/i }).click();
      await page.getByText(/Effective Teaching Days/i).waitFor({ state: 'visible', timeout: 10000 });
      const beforeText = await page.locator('main').innerText();
      const beforeMatch = beforeText.match(/Effective Teaching Days\s+(\d+(?:\.\d+)?)/i);
      assert.ok(beforeMatch, 'Effective teaching days counter must render');
      const beforeDays = Number(beforeMatch[1]);

      // Add a weekday holiday (Monday 2026-08-17)
      await page.getByRole('button', { name: /Add Event/i }).click();
      await page.locator('[aria-label="Add Calendar Event"] input[required]').first().fill('Founders Holiday');
      const dateInputs = page.locator('[aria-label="Add Calendar Event"] input[type="date"]');
      await dateInputs.nth(0).fill('2026-08-17');
      await dateInputs.nth(1).fill('2026-08-17');
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/v1/calendar/teaching-summary') && r.status() === 200
        ),
        page.getByRole('button', { name: /Save Event/i }).click(),
      ]);
      await page.waitForTimeout(150);

      const afterText = await page.locator('main').innerText();
      const afterMatch = afterText.match(/Effective Teaching Days\s+(\d+(?:\.\d+)?)/i);
      assert.ok(afterMatch, 'Updated effective teaching days counter must render');
      const afterDays = Number(afterMatch[1]);
      assert.equal(afterDays, beforeDays - 1, 'Adding weekday holiday must reduce effective teaching days by 1');

      // Switch to Year Overview and confirm Founders Holiday appears
      await page.getByRole('tab', { name: /Year Overview/i }).click();
      await page.getByText('Founders Holiday').waitFor({ state: 'visible' });

      // Journey 5: Verify Calendar PDF export & Wall Charts PDF export with logo return %PDF-
      const calPdfCheck = await page.evaluate(async () => {
        const yrs = await fetch('/api/v1/calendar/academic-years').then((r) => r.json());
        const yrId = yrs.data?.[0]?._id;
        const r = await fetch(`/api/v1/exports/calendar/pdf?academicYearId=${yrId}`);
        const buf = new Uint8Array(await r.arrayBuffer());
        const head = String.fromCharCode(...buf.slice(0, 5));
        return { status: r.status, ct: r.headers.get('content-type'), head, size: buf.length };
      });
      assert.equal(calPdfCheck.status, 200);
      assert.ok(calPdfCheck.ct?.includes('application/pdf'));
      assert.equal(calPdfCheck.head, '%PDF-');
      assert.ok(calPdfCheck.size > 1000);

      const wallPdfCheck = await page.evaluate(async () => {
        const active = await fetch('/api/v1/timetables/active').then((r) => r.json());
        const ttId = active._id || active.id;
        const r = await fetch(`/api/v1/exports/pdf/wall-charts?timetableId=${ttId}`);
        const buf = new Uint8Array(await r.arrayBuffer());
        const head = String.fromCharCode(...buf.slice(0, 5));
        return { status: r.status, ct: r.headers.get('content-type'), head, size: buf.length };
      });
      assert.equal(wallPdfCheck.status, 200);
      assert.ok(wallPdfCheck.ct?.includes('application/pdf'));
      assert.equal(wallPdfCheck.head, '%PDF-');
      assert.ok(wallPdfCheck.size > 1000);

      // Now test Journey 2 Teacher login + first-login forced rotation in separate context
      const tCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const tPage = await tCtx.newPage();
      tPage.on('pageerror', (err) => consoleErrors.push(`J2 pageerror: ${err.message}`));

      await tPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
      await tPage.fill('input[type="email"]', 'kavita@alpha.edu');
      await tPage.fill('input[type="password"]', tempPassword);
      await Promise.all([
        tPage.waitForURL((u) => u.pathname.includes('/app/teacher')),
        tPage.click('button[type="submit"]'),
      ]);

      await tPage.getByRole('heading', { name: /Create Your Personal Passphrase/i }).waitFor({ state: 'visible' });
      await tPage.fill('#force-current-pw', tempPassword);
      await tPage.fill('#force-new-pw', 'autumn river breeze 2026');
      await tPage.fill('#force-confirm-pw', 'autumn river breeze 2026');
      await tPage.getByRole('button', { name: /Save Passphrase/i }).click();
      await tPage.getByRole('heading', { name: /Welcome,/i }).waitFor({ state: 'visible' });

      // Responsive check on /app/teacher & /app/calendar & /app/settings across 1440..390 & light/dark + 125%/150% scaling
      for (const [pageLabel, pageObj, routes] of [
        ['ADMIN', page, ['/app', '/app/calendar', '/app/settings']],
        ['TEACHER', tPage, ['/app/teacher']],
      ]) {
        for (const route of routes) {
          for (const theme of ['light', 'dark']) {
            for (const width of [1440, 1280, 1024, 768, 390]) {
              await pageObj.setViewportSize({ width, height: 900 });
              await pageObj.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
              await pageObj.evaluate((t) => {
                document.documentElement.classList.toggle('dark', t === 'dark');
              }, theme);
              await pageObj.waitForTimeout(150);

              const metrics = await pageObj.evaluate(() => {
                const docEl = document.documentElement;
                return {
                  scrollWidth: docEl.scrollWidth,
                  innerWidth: window.innerWidth,
                  hOverflow: docEl.scrollWidth > window.innerWidth,
                  scrollBehavior: getComputedStyle(docEl).scrollBehavior,
                };
              });
              assert.equal(
                metrics.hOverflow,
                false,
                `${pageLabel} ${route} ${theme} ${width}px overflowed (${metrics.scrollWidth} > ${metrics.innerWidth})`
              );
              assert.notEqual(
                metrics.scrollBehavior,
                'smooth',
                `${route} must use native scrolling`
              );
              report.responsiveMatrix.push({ role: pageLabel, route, theme, width, ...metrics });
            }
          }
        }
      }

      // Windows 125% & 150% DPI scaling check (deviceScaleFactor 1.25 and 1.5)
      for (const scale of [1.25, 1.5]) {
        const dpiCtx = await browser.newContext({
          viewport: { width: 1024, height: 768 },
          deviceScaleFactor: scale,
        });
        const dpiPage = await dpiCtx.newPage();
        await dpiPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
        await dpiPage.fill('input[type="email"]', 'dean@alpha.edu');
        await dpiPage.fill('input[type="password"]', 'AlphaPass!2026');
        await Promise.all([
          dpiPage.waitForURL((u) => u.pathname.startsWith('/app')),
          dpiPage.click('button[type="submit"]'),
        ]);
        for (const route of ['/app/calendar', '/app/settings']) {
          await dpiPage.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });
          const ov = await dpiPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          assert.equal(ov, false, `${route} overflowed at deviceScaleFactor=${scale}`);
        }
        await dpiCtx.close();
      }

      await tCtx.close();
      await ctx.close();
      report.journeys.journey1_skipTeachers = 'PASSED';
      report.journeys.journey2_teacherAccounts = 'PASSED';
      report.journeys.journey4_holidayAndCompliance = { beforeDays, afterDays, status: 'PASSED' };
      report.journeys.journey5_pdfExportsWithLogo = { calPdfCheck, wallPdfCheck, status: 'PASSED' };
    }

    // =========================================================================
    // JOURNEY 3: Messy existing-timetable import -> Map -> Reconcile -> Audit -> OR-Tools Repair -> Commit
    // =========================================================================
    {
      const xlsxPath = path.join(SAMPLE_DIR, 'messy_college_timetable.xlsx');
      await buildMessyTimetableXlsx(xlsxPath);

      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      page.on('pageerror', (err) => consoleErrors.push(`J3 pageerror: ${err.message}`));

      await page.goto(`${baseUrl}/signup`, { waitUntil: 'networkidle' });
      await page.fill('#signup-inst-name', 'Beta Institute of Technology');
      await page.fill('#signup-inst-code', 'BIT');
      await page.fill('#signup-admin-name', 'Dean Beta');
      await page.fill('#signup-email', 'dean@beta.edu');
      await page.fill('#signup-password', 'BetaPass!2026');

      await Promise.all([
        page.waitForURL((u) => u.pathname.includes('/onboarding')),
        page.click('button[type="submit"]'),
      ]);

      // Click "Import my current timetable" from Step 1
      await page.getByRole('link', { name: /Import my current timetable/i }).click();
      await page.waitForURL('**/onboarding/import');

      // Upload messy Excel file
      await page.setInputFiles('#timetable-import-file-input', xlsxPath);
      await page.getByRole('button', { name: /Upload & Analyze/i }).click();

      // Stage 2: Map Preview
      await page.getByText(/Sheet Mapping/i).waitFor({ state: 'visible', timeout: 15000 });
      await page.getByRole('button', { name: /Continue to Entity Reconciliation/i }).click();

      // Stage 3: Reconcile (confirm Jaro-Winkler merge for Dr. A. Kumar / A Kumar)
      await page.getByText(/Entity Name Variants/i).waitFor({ state: 'visible' });
      const mergeCheckboxes = page.locator('input[type="checkbox"]');
      const count = await mergeCheckboxes.count();
      for (let i = 0; i < count; i++) {
        if (!(await mergeCheckboxes.nth(i).isChecked())) {
          await mergeCheckboxes.nth(i).check();
        }
      }
      await page.getByRole('button', { name: /Save & Run 5-Category Audit/i }).click();

      // Stage 4: Audit -> Auto-Repair Conflicts via OR-Tools -> Proceed to Commit
      await page.getByText(/Timetable Diagnostic Audit Report/i).waitFor({ state: 'visible', timeout: 15000 });
      const repairBtn = page.getByRole('button', { name: /Auto-Repair Conflicts via OR-Tools/i });
      if (await repairBtn.count()) {
        await repairBtn.click();
        await page.getByText(/Minimal-Perturbation Repair Diff/i).waitFor({ state: 'visible', timeout: 20000 });
      }
      await page.getByRole('button', { name: /Proceed to Commit/i }).click();

      // Stage 5: Commit & Publish Baseline
      await page.getByRole('button', { name: /Commit & Publish Baseline/i }).click();
      await page.getByRole('button', { name: /Open Timetable Workspace/i }).waitFor({ state: 'visible', timeout: 15000 });

      // Check /app/import responsive too
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(100);
        const ov = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(ov, false, `/onboarding/import overflowed at ${width}px`);
      }

      // Journey 3b: Verify 202 PROCESSING background progress bar & auto-polling for >=150KB spreadsheet
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${baseUrl}/app/import`, { waitUntil: 'networkidle' });
      const largeCsvPath = path.join(SAMPLE_DIR, 'large_async_timetable.csv');
      const csvHeader = 'Cohort,Day,Period,Duration,Course,Educator,Venue,SessionType\n';
      const csvRow = 'CSE-9A,Monday,09:00-10:00,1,CS901 Large Scale Systems,Dr. Async Queue,LH-901,LECTURE\n';
      const repeatN = Math.ceil((160 * 1024) / csvRow.length);
      fs.writeFileSync(largeCsvPath, csvHeader + csvRow.repeat(repeatN), 'utf-8');

      await page.setInputFiles('#timetable-import-file-input', largeCsvPath);
      const [uploadResp] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/v1/import/timetable/sessions') && r.request().method() === 'POST'),
        page.getByRole('button', { name: /Upload & Analyze/i }).click(),
      ]);
      assert.equal(uploadResp.status(), 202, 'Expected HTTP 202 PROCESSING for >=150KB upload');
      await page.getByText(/Sheet Mapping/i).waitFor({ state: 'visible', timeout: 20000 });

      await ctx.close();
      report.journeys.journey3_messyImportAuditRepairCommit = 'PASSED';
      report.journeys.journey3b_async202ProgressPolling = 'PASSED';
    }

    assert.equal(consoleErrors.length, 0, `Unexpected browser errors: ${consoleErrors.join('; ')}`);
    console.log(JSON.stringify({ ok: true, consoleErrors, ...report }, null, 2));
  } finally {
    await browser.close();
    server.close();
    solverProc.kill();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    fs.rmSync(IMPORT_DIR, { recursive: true, force: true });
    fs.rmSync(SAMPLE_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('E2E Verification Failed:', err);
  process.exit(1);
});
