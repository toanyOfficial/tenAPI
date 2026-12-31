import { residual } from './s7/residual.js';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { decide, writeReport } from './report.js';

const mode = process.argv[2];
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const unit = async () =>
  execFileSync(
    process.execPath,
    [
      '--test',
      'test/api.test.js',
      'test/console.test.js',
      'test/s0/*.test.js',
      'test/s1/*.test.js',
      'test/s2/*.test.js',
      'test/s3/*.test.js',
      'test/s7/*.test.js',
      'test/s6/*.test.js',
      'test/s5/*.test.js',
      'test/s4/*.test.js'
    ],
    {
      env: { PATH: process.env.PATH },
      stdio: 'inherit',
      timeout: 60000
    }
  );
const official = async (row) => {
  row.pythonRequired = ['s7', 'all'].includes(mode);
  row.phase = 'prepare';
  const { verifyOfficial } = await import('./official.js');
  await verifyOfficial(row);
};
const suites = {
  contracts: { unit },
  official: { official },
  s0: { unit, official },
  s1: { unit, official },
  s2: { unit, official },
  s3: { unit, official },
  s4: { unit, official },
  s5: { unit, official },
  s6: { unit, official },
  s7: { unit, official },
  residual: { residual },
  all: { unit, official, residual, web: null, mixedLoad: null, fieldReview: null }
};
if (!Object.hasOwn(suites, mode)) throw Error('Unknown verification scope');
const plan = suites[mode];
const report = {
  mode,
  run: randomUUID(),
  timestamp: new Date().toISOString(),
  candidateCommit: git('rev-parse', 'HEAD'),
  dirty: !!git('status', '--porcelain'),
  results: []
};
for (const [id, execute] of Object.entries(plan)) {
  const row = { id, status: 'PENDING' };
  report.results.push(row);
  if (!execute) {
    if (id === 'fieldReview') row.status = 'MANUAL';
    continue;
  }
  try {
    const status = await execute(row);
    row.status = status ?? 'PASS';
  } catch (err) {
    const error = err.error ?? err;
    // Never serialize subprocess arguments, HTTP payloads, environment or SQL.
    row.status = ['prepare', 'docker', 'baseline'].includes(row.phase) ? 'BLOCKED' : 'FAIL';
    const frame = err.stack?.match(/\/verification\/([a-zA-Z0-9_./-]+\.js:\d+:\d+)/)?.[1];
    row.reason = [row.phase, error.code || error.name, err.cause?.code, frame].filter(Boolean).join(' / ');
  }
}
report.status = decide(Object.keys(plan), report.results)
  ? 'PASS'
  : report.results.some((r) => r.status === 'FAIL')
    ? 'FAIL'
    : 'INCOMPLETE';
writeReport(report);
if (report.status !== 'PASS') process.exitCode = 1;
