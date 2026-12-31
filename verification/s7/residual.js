import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const spec = 'd6d4e813a6b76a2abad11411bb5fcb9231735755';
const python = 'docs/send_mass_messages.py';
const checks = {
  driver: 'mysql2?|drizzle-orm|pymysql|sqlalchemy|prisma|sequelize|typeorm|knex',
  config: 'DATABASE_URL|DB_(HOST|PORT|NAME|USER|PASS)|MYSQL_[A-Z_]+',
  connection: 'create(Connection|Pool)|beginTransaction|mysqlTable|drizzle[(]',
  access:
    '(db|database|tx|executor|pool|cursor|connection)[?]?[.](execute|query|select|transaction|insert|update|delete|connect)|/(db|schema)([.][a-z]+)?["\x27]',
  sql: 'sql[[:space:]]*`|sql[.]raw|INSERT (IGNORE )?INTO |DELETE FROM |CREATE TABLE |UPDATE [a-z_]+ SET |SELECT .+ FROM ',
  batch: 'send_mass_messages|send-mass-messages|batch:send-mass-messages'
};
function git(repo, args, grep = false) {
  const r = spawnSync('git', ['-C', repo, ...args], { maxBuffer: 8 * 1024 * 1024 });
  if (grep && r.status === 1) return [];
  if (r.status !== 0) throw Error('Missing web checkout or pinned git object');
  return grep ? r.stdout.toString().split('\0').filter(Boolean) : r.stdout;
}
export function baselineCoverage(catalog, baseline) {
  const ids = Array.from({ length: 222 }, (_, i) => i + 1);
  assert.deepEqual(
    catalog.map((r) => Number(r.key.slice(2))).sort((a, b) => a - b),
    ids
  );
  assert.equal(baseline.length, 241);
  assert.equal(new Set(baseline.map((r) => JSON.stringify([r.id, r.label]))).size, baseline.length);
  assert.deepEqual(
    [...new Set(baseline.flatMap((r) => r.ids))].sort((a, b) => a - b),
    ids
  );
  assert.ok(baseline.every((r) => /^[0-9a-f]{64}$/.test(r.fingerprint)));
}
export function scanWeb(repo, revision = 'origin/main') {
  const commit = git(repo, ['rev-parse', '--verify', '--end-of-options', revision + '^{commit}'])
    .toString()
    .trim();
  assert.match(commit, /^[a-f0-9]{40}$/);
  const read = (file) => JSON.parse(git(repo, ['show', spec + ':verification/' + file + '.json']));
  const catalog = read('catalog'),
    baseline = read('baseline');
  baselineCoverage(catalog, baseline);
  const known = new Set(catalog.map((r) => r.f));
  const paths = git(repo, ['ls-tree', '-r', '--name-only', '-z', commit], true);
  const matches = new Map();
  for (const [kind, pattern] of Object.entries(checks)) {
    for (const path of git(
      repo,
      [
        'grep',
        '-ilzE',
        pattern,
        commit,
        '--',
        '*.ts',
        '*.tsx',
        '*.js',
        '*.jsx',
        '*.mjs',
        '*.cjs',
        '*.py',
        '*.sql',
        '*.sh',
        '*.yml',
        '*.yaml',
        '*.service',
        '*.timer',
        'package.json',
        'Dockerfile',
        '*cron*'
      ],
      true
    )) {
      const file = path.slice(commit.length + 1);
      if (/(^verification\/|\.test\.|\.spec\.|__tests__\/|^scripts\/(test-|verify-))/.test(file)) continue;
      if (!matches.has(file)) matches.set(file, []);
      matches.get(file).push(kind);
    }
  }
  const findings = [...matches]
    .map(([file, signals]) => ({ file, signals, inOriginalCatalog: known.has(file) }))
    .sort((a, b) => a.file.localeCompare(b.file));
  const pythonHash = paths.includes(python)
    ? createHash('sha256')
        .update(git(repo, ['show', commit + ':' + python]))
        .digest('hex')
    : null;
  return {
    commit,
    spec,
    originalCases: baseline.length,
    originalIds: catalog.length,
    pythonMatchesReference: pythonHash === 'f6cd1216b9770e62286bad99a6afd3a462d1dafe7b2ab6493dd93d1e68b0b843',
    operations: catalog
      .filter((r) =>
        [35, 73, 195, 213, 214, 215, 216, 217, 218, 219, 220, 221].includes(Number(r.key.slice(2)))
      )
      .map((r) => ({ id: r.key, file: r.f, present: paths.includes(r.f) })),
    findings
  };
}
export function residual(row) {
  row.phase = 'prepare';
  if (!process.env.WEB_REPO) throw Error('WEB_REPO required');
  const result = scanWeb(process.env.WEB_REPO, process.env.WEB_REV);
  Object.assign(row, result);

  row.reason =
    result.commit.slice(0, 12) +
    ' • ' +
    result.findings.length +
    ' files to review, ' +
    result.operations.length +
    ' operational items';
  return result.findings.length ? 'PENDING' : 'PASS';
}
