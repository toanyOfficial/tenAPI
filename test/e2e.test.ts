import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
test('compiled main runs without DB; process env overrides .env; SIGTERM exits under 30s', { timeout: 15000 }, async () => {
  const socket = createServer();
  socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
  const address = socket.address(); assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>(resolveClose => socket.close(() => resolveClose()));
  const cwd = await mkdtemp(join(tmpdir(), 'platform-api-test-'));
  await writeFile(join(cwd, '.env'), 'PORT=1\nHOST=invalid.invalid\n');
  const child = spawn(process.execPath, [resolve('dist/main.js')], {
    cwd, env: { PATH: process.env.PATH, NODE_ENV: 'test', PORT: String(port), HOST: '127.0.0.1', HOSTNAME: 'invalid.invalid' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const exit = once(child, 'exit');
  let output = '';
  child.stdout.on('data', chunk => { output += String(chunk); });
  try {
    for (let i = 0; i < 100 && !output.includes('listening'); i++) {
      if (child.exitCode !== null) throw new Error('Server exited during startup');
      await new Promise(resolveWait => setTimeout(resolveWait, 50));
    }
    assert.ok(output.includes('listening'));
    for (const [path, status] of [['/health/live', 200], ['/health/ready', 503], ['/', 503]] as const) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.equal(response.status, status);
      await response.arrayBuffer();
    }
    const started = Date.now(); child.kill('SIGTERM');
    const [code, signal] = await exit;
    assert.equal(code, 0); assert.equal(signal, null);
    assert.ok(Date.now() - started < 30000);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
    await rm(cwd, { recursive: true, force: true });
  }
});
