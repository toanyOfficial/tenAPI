import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import mysql from 'mysql2/promise';

export const baseline = 'd887504b172b4a0ff9a4b36ee3b35b329ed6c00a';
export const consumer = '0c40d952fe37c852e26cca905b0e80c3f3c0e42a';
export const image = 'mysql:9.4.0@sha256:135bc87cce147c3d28cecb9ad270b814cb52805af7ddeea83bfcaf157d05a6b2';
export const cleanEnv = { PATH: process.env.PATH, TZ: 'UTC', LANG: 'C.UTF-8' };
export const token = () => randomBytes(32).toString('hex');
export const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 300000,
    ...options
  }).trim();

export function archive(repo, rev, dir, files) {
  mkdirSync(dir);
  const input = execFileSync('git', ['-C', repo, 'archive', rev, ...files], { maxBuffer: 8e6 });
  run('tar', ['xf', '-', '-C', dir], { input });
}

export function prepare(temp) {
  archive('.', baseline, temp + '/old', [
    'src',
    'package.json',
    'package-lock.json',
    '스키마.md',
    'docs/dandorak_official.openapi.yaml'
  ]);
  // Reuse installed modules only when the provider dependency lock is identical.
  if (!readFileSync(temp + '/old/package-lock.json').equals(readFileSync('package-lock.json'))) {
    throw new Error('Install the baseline dependencies separately after lock changes');
  }
  symlinkSync(resolve('node_modules'), temp + '/old/node_modules');
  const repo = process.env.OFFICIAL_REPO || '../dandorak_official';
  const dir = temp + '/official';
  archive(repo, consumer, dir, [
    'lib/menu.js',
    'server.js',
    'package.json',
    'scripts/menu.test.mjs',
    'public/menu.html',
    'public/menu.js',
    'public/image-detail.js',
    'public/styles.css'
  ]);
  symlinkSync(resolve('verification/node_modules'), dir + '/node_modules');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  for (const folder of ['goods', 'goods-lite']) {
    const path = dir + '/public/assets/images/' + folder;
    mkdirSync(path, { recursive: true });
    for (const id of [1, 2, 3, 4, 8, 9]) writeFileSync(path + '/' + id + '.png', png);
  }
}

const docker = (...args) => run('docker', args);
export async function database(temp, cleanup) {
  const password = token();
  const id = docker(
    'run',
    '--rm',
    '-d',
    '-p',
    '127.0.0.1::3306',
    '-e',
    'MYSQL_INITDB_SKIP_TZINFO=1',
    '-e',
    'MYSQL_ROOT_PASSWORD=' + password,
    image
  );
  cleanup.defer(() => docker('rm', '-fv', id));
  const port = Number(docker('port', id, '3306/tcp').split(':').at(-1));
  if (!Number.isInteger(port)) throw new Error('Missing Docker port');
  for (let i = 0; i < 120; i++) {
    try {
      const key = docker('exec', id, 'cat', '/var/lib/mysql/public_key.pem');
      writeFileSync(temp + '/mysql.pub', key);
      const db = await mysql.createConnection({
        host: '127.0.0.1',
        port,
        user: 'root',
        password,
        serverPublicKey: key,
        connectTimeout: 1200
      });
      cleanup.defer(() => db.end());
      return { db, port };
    } catch {
      await sleep(500);
    }
  }
  throw new Error('Fixture MySQL failed to start');
}

export async function seed({ db, port }, temp, name) {
  if (!['reference', 'candidate'].includes(name)) throw new Error('Unexpected fixture');
  const password = token();
  await db.query('CREATE DATABASE ' + name);
  await db.query('USE ' + name);
  const schema = readFileSync(temp + '/old/스키마.md', 'utf8');
  for (const table of ['dandorak_category', 'dandorak_item', 'dandorak_item_position']) {
    const start = schema.indexOf('CREATE TABLE IF NOT EXISTS \x60' + table + '\x60');
    if (start < 0) throw new Error('Missing fixture schema');
    await db.query(schema.slice(start, schema.indexOf(';\n', start)));
  }
  await db.query(
    "INSERT INTO dandorak_category(id,name,remark) VALUES (1,'기본',NULL),(2,'빈',''),(7,'특선','안내'),(9,'기타',NULL),(10,'제외',NULL)"
  );
  for (const [id, price, parts] of [
    [1, 16000, [108, { id: '5' }, 108, 999, 6]],
    [2, 9000],
    [3, 12000],
    [4, 10000],
    [5, 0],
    [6, 10],
    [8, -1],
    [9, 50000],
    [108, 0],
    [119, 12000]
  ]) {
    await db.execute(
      'INSERT INTO ' +
        name +
        '.dandorak_item(id,name,long_name,main_dish,price,included_item_set) VALUES(?,?,?,?,?,?)',
      [id, id === 6 ? ' ' : '상품' + id, '시험 도시락', '주찬', price, JSON.stringify(parts ?? null)]
    );
  }
  await db.query(
    'INSERT INTO dandorak_item_position(seq,category_id,item_id) VALUES ' +
      '(1,7,1),(2,7,2),(1,1,3),(1,1,3),(1,9,4),(2,1,1),(1,2,8),(1,10,3),(3,7,9),(4,7,119),(5,7,5)'
  );
  await db.query("CREATE USER ?@'%' IDENTIFIED BY ?", [name, password]);
  await db.query('GRANT SELECT ON ' + name + ".* TO ?@'%'", [name]);
  return {
    DB_HOST: '127.0.0.1',
    DB_PORT: String(port),
    DB_NAME: name,
    DB_USER: name,
    DB_PASSWORD: password,
    DB_PUBLIC_KEY_FILE: temp + '/mysql.pub'
  };
}

export async function freePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

export async function start(cwd, cmd, args, env, cleanup, portName = 'PORT') {
  const port = await freePort();
  const child = spawn(cmd, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...cleanEnv, ...env, [portName]: String(port) }
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  cleanup.defer(async () => {
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 2500);
    await closed;
    clearTimeout(timer);
  });
  await Promise.race([
    once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
    once(child, 'error').then(([error]) => {
      throw error;
    }),
    closed.then(() => {
      throw new Error('Server exited');
    })
  ]);
  return 'http://127.0.0.1:' + port;
}
