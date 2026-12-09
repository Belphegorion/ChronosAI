import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const patterns = [
  { name: 'Google AIza API Key', re: /AIza[0-9A-Za-z\-_]{35}/g },
  { name: 'Private Key PEM', re: /-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
  { name: 'AWS Access Key', re: /AKIA[0-9A-Z]{16}/g },
  { name: 'GitHub PAT', re: /gh[pousr]_[A-Za-z0-9_]{36,}/g },
  { name: 'Hardcoded JWT Secret Fallback', re: /prod_(access|refresh)_secret_chronosai|super_secret_chronos_key/g },
  { name: 'Mongo URI w/ Credentials', re: /mongodb(\+srv)?:\/\/[^/\s:@]+:[^/\s@]+@/g },
];

const trackedFiles = execSync('git ls-files', { cwd: rootDir, encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean);

const headMatches = [];
for (const rel of trackedFiles) {
  if (rel.startsWith('audit/') || rel.endsWith('.png') || rel.endsWith('.jpg') || rel.endsWith('.pdf') || rel.endsWith('.lock') || rel === 'package-lock.json') continue;
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) continue;
  const stat = fs.statSync(full);
  if (stat.size > 1_000_000) continue;
  const content = fs.readFileSync(full, 'utf8');
  for (const p of patterns) {
    const matches = content.match(p.re);
    if (matches && matches.length > 0) {
      headMatches.push({ file: rel, pattern: p.name, count: matches.length, sample: matches[0].slice(0, 28) + '...' });
    }
  }
}

// Check git history for AIza or BEGIN PRIVATE KEY or super_secret
const historyFindings = [];
for (const token of ['AIza', 'BEGIN PRIVATE KEY', 'super_secret_chronos_key', 'prod_access_secret_chronosai']) {
  try {
    const out = execSync(`git log --all -S "${token}" --oneline`, { cwd: rootDir, encoding: 'utf8' }).trim();
    if (out) {
      historyFindings.push({ token, commits: out.split(/\r?\n/).slice(0, 15) });
    }
  } catch {
    // ignore
  }
}

// Check if .env is ignored and present locally
const dotenvTracked = trackedFiles.includes('.env');
const envPath = path.join(rootDir, '.env');
let envLocalKeys = [];
if (fs.existsSync(envPath)) {
  envLocalKeys = fs.readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => {
      const idx = l.indexOf('=');
      const k = l.slice(0, idx).trim();
      const v = l.slice(idx + 1).trim();
      return { key: k, isEmpty: v.length === 0, len: v.length };
    });
}

const out = { dotenvTracked, envLocalKeys, headMatches, historyFindings };
fs.writeFileSync(path.join(rootDir, 'audit', 'out', 'phase0_secrets.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
