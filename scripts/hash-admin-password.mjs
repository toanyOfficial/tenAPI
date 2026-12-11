import { randomBytes, scrypt, createHmac } from 'node:crypto';
import { emitKeypressEvents } from 'node:readline';
import { config } from 'dotenv';
// Read only this tool's secret fallback; never override an injected process value.
const defaults = {};
config({ processEnv: defaults, quiet: true });
const secret = process.env.SESSION_SECRET ?? defaults.SESSION_SECRET ?? '';
async function password() {
  if (!process.stdin.isTTY) {
    let input = '';
    for await (const chunk of process.stdin) { input += chunk; if (input.length > 4096) throw new Error('Input too long'); }
    return input.replace(/\r?\n$/, '');
  }
  process.stderr.write('관리자 비밀번호 (화면에 표시되지 않음): ');
  emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return await new Promise((resolve, reject) => {
    let value = '';
    const stop = () => { process.stdin.removeListener('keypress', keypress); process.stdin.setRawMode(false); process.stdin.pause(); process.stderr.write('\n'); };
    const keypress = (text, key) => {
      if (key?.ctrl && key.name === 'c') { stop(); reject(new Error('Cancelled')); }
      else if (key?.name === 'return') { stop(); resolve(value); }
      else if (key?.name === 'backspace') value = value.slice(0, -1);
      else if (text && !key?.ctrl && !key?.meta && !/[\r\n\x00-\x1f]/.test(text) && value.length < 1024) value += text;
    };
    process.stdin.on('keypress', keypress);
  });
}
try {
  if (process.argv.slice(2).some(argument => argument !== '--hmac')) throw new Error('Do not pass passwords as command-line arguments');
  const plain = await password();
  if (plain.length < 12 || plain.length > 1024) throw new Error('Password must be 12–1024 characters');
  if (process.argv.includes('--hmac')) {
    if (Buffer.byteLength(secret) < 32) throw new Error('SESSION_SECRET must contain at least 32 bytes');
    console.log('hmac-sha256:' + createHmac('sha256', secret).update(plain).digest('hex'));
  } else {
    const salt = randomBytes(16);
    const hash = await new Promise((resolve, reject) => scrypt(plain, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
    console.log('scrypt:' + salt.toString('hex') + ':' + hash.toString('hex'));
  }
} catch (error) { process.stderr.write(error.message + '\n'); process.exitCode = 1; }
