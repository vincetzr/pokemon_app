/**
 * Run the scanner's browser checks.
 *
 *   npm run verify:scanner                          every suite
 *   npm run verify:scanner -- --only grading,smoke  just those
 *   npm run verify:scanner -- --update-counts       accept the current check counts
 *   npm run verify:scanner -- --jobs 1              one suite at a time
 *
 * Each suite in scripts/verify/suites/ runs as its own process and ends by
 * printing `RESULT <name> <passed>/<total>`. A suite passes only when every
 * check passed AND it ran at least as many checks as counts.json records for
 * it — because the regression that actually happened was not a red check, it
 * was assertions silently disappearing when harness files came back stale.
 *
 * It refuses to run against a stale page: the suites drive docs/index.html,
 * so a template edit that was never rebuilt would be tested as the old code.
 */

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, createWriteStream } from 'node:fs';
import { cpus } from 'node:os';
import { basename, join } from 'node:path';
import { ROOT, RESULTS_DIR } from './lib.mjs';
import { missingCards } from './fixtures.mjs';

const SUITES = join(ROOT, 'scripts', 'verify', 'suites');
const COUNTS = join(ROOT, 'scripts', 'verify', 'counts.json');

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const value = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const only = value('--only') ? value('--only').split(',').map((s) => s.trim()).filter(Boolean) : null;
const jobs = Math.max(1, Number(value('--jobs')) || Math.max(1, Math.floor(cpus().length / 2)));
const update = flag('--update-counts');

// 1. The page under test must be the template under test.
try {
  execFileSync(process.execPath, [join(ROOT, 'scripts', 'rebuild-scanner.mjs'), '--check'], { stdio: 'pipe' });
} catch (err) {
  console.error((err.stderr || err.stdout || '').toString().trim() || 'docs/index.html is out of date');
  console.error('Run `npm run rebuild:scanner` first — the checks drive the built page, not the template.');
  process.exit(2);
}

// 2. The official card images most suites build their photos from.
const missing = missingCards();
if (missing.length) {
  console.log('fetching missing card fixtures: ' + missing.join(', '));
  try {
    execFileSync('npx', ['tsx', join(ROOT, 'scripts', 'fetch-fixtures.ts')],
      { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
  } catch { /* reported below */ }
  const still = missingCards();
  if (still.length) console.error('still missing: ' + still.join(', ') + ' — suites that need them will fail');
}

// 3. Run.
const names = readdirSync(SUITES).filter((f) => f.endsWith('.mjs')).map((f) => basename(f, '.mjs')).sort();
const chosen = only ? names.filter((n) => only.includes(n)) : names;
if (only) for (const n of only) if (!names.includes(n)) { console.error('no suite named ' + n); process.exit(2); }
const expected = existsSync(COUNTS) ? JSON.parse(readFileSync(COUNTS, 'utf8')) : {};
mkdirSync(RESULTS_DIR, { recursive: true });

function runOne(name) {
  return new Promise((resolveRun) => {
    const log = join(RESULTS_DIR, name + '.log');
    const out = createWriteStream(log);
    const started = Date.now();
    const child = spawn(process.execPath, [join(SUITES, name + '.mjs')],
      { cwd: ROOT, env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
    let text = '';
    const take = (b) => { text += b; out.write(b); };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('close', (code) => {
      out.end();
      const m = text.match(/^RESULT (\S+) (\d+)\/(\d+)/m);
      resolveRun({
        name, code, log, secs: (Date.now() - started) / 1000,
        passed: m ? Number(m[2]) : null, total: m ? Number(m[3]) : null,
        tail: text.trim().split('\n').slice(-12).join('\n'),
      });
    });
  });
}

const queue = [...chosen];
const results = [];
console.log('running ' + chosen.length + ' suite(s), ' + jobs + ' at a time\n');
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
  while (queue.length) {
    const name = queue.shift();
    const r = await runOne(name);
    results.push(r);
    const state = r.total == null ? 'CRASH' : r.passed === r.total ? 'pass ' : 'FAIL ';
    console.log(state + ' ' + name.padEnd(22) + (r.total == null ? '' : (r.passed + '/' + r.total).padStart(9)) +
      ('  ' + r.secs.toFixed(0) + 's').padStart(8));
  }
}));

// 4. Report, including count drift.
results.sort((a, b) => a.name.localeCompare(b.name));
let bad = 0;
console.log('\n' + 'suite'.padEnd(22) + 'checks'.padStart(9) + '  expected  status');
for (const r of results) {
  const exp = expected[r.name];
  let status;
  if (r.total == null) status = 'CRASHED (exit ' + r.code + ') — see ' + r.log;
  else if (r.passed !== r.total) status = 'FAILED — see ' + r.log;
  else if (exp != null && r.total < exp) status = 'LOST CHECKS: ran ' + r.total + ', counts.json expects ' + exp;
  else status = exp == null ? 'ok (new — not in counts.json)' : r.total > exp ? 'ok (more checks than recorded)' : 'ok';
  if (!status.startsWith('ok')) bad++;
  console.log(r.name.padEnd(22) + (r.total == null ? '—' : r.passed + '/' + r.total).padStart(9) +
    String(exp ?? '—').padStart(10) + '  ' + status);
  if (!status.startsWith('ok')) console.log(r.tail.split('\n').map((l) => '      | ' + l).join('\n'));
}
const sum = results.reduce((s, r) => s + (r.passed || 0), 0);
const tot = results.reduce((s, r) => s + (r.total || 0), 0);
console.log('\n' + sum + '/' + tot + ' checks across ' + results.length + ' suite(s)' + (bad ? ', ' + bad + ' NOT OK' : ', all ok'));

if (update) {
  const next = { ...expected };
  for (const r of results) if (r.total != null && r.passed === r.total) next[r.name] = r.total;
  const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(COUNTS, JSON.stringify(sorted, null, 2) + '\n');
  console.log('counts.json updated');
}
process.exit(bad ? 1 : 0);
