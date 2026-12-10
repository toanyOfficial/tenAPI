// Explicit opt-in: creates and removes one isolated MySQL 9.4 container. Never accepts a remote DB URL.
import { spawnSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
const image = 'mysql:9.4.0@sha256:135bc87cce147c3d28cecb9ad270b814cb52805af7ddeea83bfcaf157d05a6b2';
const name = `platform-api-test-${randomBytes(6).toString('hex')}`;
const password = randomBytes(24).toString('hex');
const dockerEnv = { ...process.env, MYSQL_ROOT_PASSWORD: password };
for (const key of [
  'DOCKER_HOST',
  'DOCKER_CONTEXT',
  'DOCKER_TLS',
  'DOCKER_TLS_VERIFY',
  'DOCKER_CERT_PATH',
])
  delete dockerEnv[key];
const docker = (...args) => {
  const result = spawnSync('docker', ['--host=unix:///var/run/docker.sock', ...args], {
    env: dockerEnv,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error('Managed test-container command failed');
  return result.stdout.trim();
};
const trustDir = await mkdtemp(join(tmpdir(), 'platform-api-db-trust-'));
let created = false;
try {
  docker(
    'run',
    '--detach',
    '--name',
    name,
    '--memory=1g',
    '--cpus=2',
    '--tmpfs',
    '/var/lib/mysql',
    '--publish',
    '127.0.0.1::3306',
    '--env',
    'MYSQL_ROOT_PASSWORD',
    '--env',
    'MYSQL_DATABASE=platform_api_test',
    image
  );
  created = true;
  let ready = false;
  for (let attempt = 0; attempt < 90; attempt++) {
    // Probe readiness without passing or printing a password. Final authentication is checked by the tests.
    const result = spawnSync(
      'docker',
      [
        '--host=unix:///var/run/docker.sock',
        'exec',
        name,
        'mysqladmin',
        '--protocol=tcp',
        '--host=127.0.0.1',
        'ping',
        '--silent',
      ],
      { env: dockerEnv, encoding: 'utf8' }
    );
    if (result.status === 0) {
      ready = true;
      break;
    }
    await delay(1000);
  }
  if (!ready) throw new Error('Isolated MySQL did not become ready');
  const publicKey = docker('exec', name, 'cat', '/var/lib/mysql/public_key.pem');
  if (!publicKey.startsWith('-----BEGIN PUBLIC KEY-----'))
    throw new Error('Missing managed server public key');
  const keyPath = join(trustDir, 'server-public.pem');
  await writeFile(keyPath, publicKey, { mode: 0o600 });
  const port = docker('port', name, '3306/tcp').split(':').at(-1);
  if (!port || !/^\d+$/.test(port)) throw new Error('Missing local test port');
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    DB_ENABLED: 'true',
    DB_HOST: '127.0.0.1',
    DB_PORT: port,
    DB_USER: 'root',
    DB_PASSWORD: password,
    DB_NAME: 'platform_api_test',
    DB_TLS_MODE: 'disabled',
    DB_SERVER_PUBLIC_KEY_FILE: keyPath,
    TEST_DATABASE_MANAGED_CONTAINER: name,
  };
  delete env.DB_TLS_CA_FILE;
  env.CARD_ENCRYPTION_KEY_BASE64 = randomBytes(32).toString('base64');
  await mkdir('.test-dist/src/assets', { recursive: true });
  await cp('assets/tax-invoice-template.xlsx', '.test-dist/src/assets/tax-invoice-template.xlsx');
  for (const file of ['v2.test.js', 'database.test.js']) {
    const child = spawn(process.execPath, ['--test', '.test-dist/test/mysql/' + file], {
      env,
      stdio: 'inherit',
    });
    const status = await new Promise((resolve, reject) => {
      child.on('exit', resolve);
      child.on('error', reject);
    });
    if (status !== 0) {
      process.exitCode = status ?? 1;
      break;
    }
  }
} catch {
  console.error('Isolated MySQL validation failed. No production DB was contacted.');
  process.exitCode = 1;
} finally {
  try {
    if (created) docker('rm', '--force', name);
  } finally {
    await rm(trustDir, { recursive: true, force: true });
  }
}
