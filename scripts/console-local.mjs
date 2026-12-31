// A disposable console for local UI testing. Keep project credentials out of the child process.
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const cwd = await mkdtemp(join(tmpdir(), 'tenapi-local-'));
const password = randomBytes(16).toString('hex');
const port = process.env.PORT || '3900';
const child = spawn(process.execPath, [resolve('dist/main.js')], {
  cwd, stdio: 'inherit',
  env: {
    PORT: port, NODE_ENV: 'development', DB_ENABLED: 'false',
    ADMIN_ID: 'tester', ADMIN_PASSWORD: password, SESSION_SECRET: randomBytes(32).toString('hex')
  }
});
console.log(`http://127.0.0.1:${port}/console · DB 비활성\n임시 아이디 tester\n임시 비밀번호 ${password}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
child.once('exit', async code => {
  await rmdir(cwd);
  process.exitCode = code ?? 1;
});
