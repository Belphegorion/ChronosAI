import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Verify circular dependencies / orphan files via static graph on apps/server/src
const serverSrc = path.join(rootDir, 'apps', 'server', 'src');
function walk(dir: string): string[] {
  const res: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) res.push(...walk(f));
    else if (e.name.endsWith('.ts')) res.push(f);
  }
  return res;
}

const files = walk(serverSrc);
const graph = new Map<string, string[]>();
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8');
  const deps: string[] = [];
  const re = /(?:import|from)\s+['"](\.[^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(txt)) !== null) {
    let target = path.resolve(path.dirname(f), m[1].replace(/\.js$/, '.ts'));
    if (!fs.existsSync(target)) {
      const idxTarget = path.resolve(path.dirname(f), m[1], 'index.ts');
      if (fs.existsSync(idxTarget)) target = idxTarget;
    }
    if (fs.existsSync(target)) deps.push(target);
  }
  graph.set(f, deps);
}

// Detect strongly connected / direct cycles
const cycles: string[][] = [];
const visited = new Set<string>();
const stack: string[] = [];
const onStack = new Set<string>();

function dfs(node: string) {
  visited.add(node);
  onStack.add(node);
  stack.push(node);
  for (const next of graph.get(node) || []) {
    if (!visited.has(next)) {
      dfs(next);
    } else if (onStack.has(next)) {
      const idx = stack.indexOf(next);
      const cyc = stack.slice(idx).map((p) => path.relative(serverSrc, p).replace(/\\/g, '/'));
      cycles.push(cyc);
    }
  }
  stack.pop();
  onStack.delete(node);
}
for (const f of files) {
  if (!visited.has(f)) dfs(f);
}

// Detect unused internal files (excluding entrypoints, seeds, migrations)
const incomingCount = new Map<string, number>();
for (const f of files) incomingCount.set(f, 0);
for (const deps of graph.values()) {
  for (const d of deps) incomingCount.set(d, (incomingCount.get(d) || 0) + 1);
}
const zeroIncoming = files
  .filter((f) => (incomingCount.get(f) || 0) === 0)
  .map((f) => path.relative(serverSrc, f).replace(/\\/g, '/'))
  .filter((rel) => !['index.ts', 'app.ts', 'db/migrations/cli.ts', 'seeds/devSeed.ts', 'seeds/sistecSeed.ts'].includes(rel));

// Wait-free targeted fault injection via Node loader / temp copy?
// Test 2 mutations on leaveRulesEngine & aiConstraintService in a temporary workspace under os.tmpdir() using junction node_modules!
const tmpSandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'chronos-mut-'));
fs.cpSync(path.join(rootDir, 'apps', 'server', 'src'), path.join(tmpSandbox, 'src'), { recursive: true });
fs.cpSync(path.join(rootDir, 'apps', 'server', 'tests'), path.join(tmpSandbox, 'tests'), { recursive: true });
fs.copyFileSync(path.join(rootDir, 'apps', 'server', 'package.json'), path.join(tmpSandbox, 'package.json'));
fs.copyFileSync(path.join(rootDir, 'apps', 'server', 'tsconfig.json'), path.join(tmpSandbox, 'tsconfig.json'));
fs.copyFileSync(path.join(rootDir, 'apps', 'server', 'vitest.config.ts'), path.join(tmpSandbox, 'vitest.config.ts'));
fs.symlinkSync(path.join(rootDir, 'node_modules'), path.join(tmpSandbox, 'node_modules'), 'junction');

function runMutant(label: string, relFile: string, find: string, replace: string, testFile: string) {
  const target = path.join(tmpSandbox, relFile);
  const orig = fs.readFileSync(target, 'utf8');
  if (!orig.includes(find)) {
    return { label, applied: false, killed: false, reason: 'target snippet not found' };
  }
  fs.writeFileSync(target, orig.replace(find, replace), 'utf8');
  let killed = false;
  let exitCode = 0;
  let snippet = '';
  try {
    execSync(`npx vitest run ${testFile}`, { cwd: tmpSandbox, stdio: 'pipe', timeout: 60_000 });
    killed = false;
  } catch (err: any) {
    killed = true;
    exitCode = err?.status ?? 1;
    snippet = (err?.stdout?.toString() || err?.stderr?.toString() || '').split(/\r?\n/).filter((l: string) => /FAIL|AssertionError|expected/i.test(l)).slice(0, 4).join(' | ');
  } finally {
    fs.writeFileSync(target, orig, 'utf8');
  }
  return { label, applied: true, killed, exitCode, failureSnippet: snippet };
}

const mutations = [
  runMutant(
    'LeaveEngine: Disable ENCLOSED_ONLY sandwich counting',
    'src/services/leaveRulesEngine.ts',
    "policy.sandwichMode === 'ENCLOSED_ONLY'",
    "policy.sandwichMode === 'IMPOSSIBLE_SENTINEL'",
    'tests/leave-and-substitution.test.ts'
  ),
  runMutant(
    'LeaveController: Disable anti-self-approval guard',
    'src/controllers/leaveController.ts',
    'doc.submittedByUserId.toString() === user.userId ||',
    'false && doc.submittedByUserId.toString() === user.userId ||',
    'tests/leave-and-substitution.test.ts'
  ),
  runMutant(
    'AIValidator: Disable break-straddle rejection',
    'src/services/aiConstraintService.ts',
    'const straddleCheck = checkIntervalBreakStraddle(',
    'const straddleCheck = { valid: true, message: "" }; const _ignoredStraddle = checkIntervalBreakStraddle(',
    'tests/ai-constraint-pipeline.test.ts'
  ),
];

fs.rmSync(tmpSandbox, { recursive: true, force: true });

const result = { circularImportsCount: cycles.length, circularImports: cycles, unreferencedFiles: zeroIncoming, mutations };
fs.writeFileSync(path.join(rootDir, 'audit', 'out', 'phase8_quality_mutation.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
