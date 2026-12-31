import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const loginPage = readFileSync(new URL('../assets/console/login.html', import.meta.url), 'utf8');
const cookie = '__Host-tenapi-console';
const attributes = 'Path=/; Secure; HttpOnly; SameSite=Strict';
const idle = 30 * 60_000;
const lifetime = 8 * 60 * 60_000;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 32, options);
  return 'scrypt-v1:' + salt.toString('hex') + ':' + hash.toString('hex');
}

if (import.meta.main) {
  const password = randomBytes(24).toString('base64url');
  console.log('관리자 로그인 비밀번호 (안전하게 보관하세요)\n' + password);
  console.log('\n.env에 추가할 설정\nCONSOLE_PASSWORD_HASH=' + await hashPassword(password));
}

async function readLogin(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) {
      req.resume();
      return null;
    }
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString());
}

export function createAuth({ origin, admin, passwordHash }) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin) throw Error('Expected an HTTPS CONSOLE_ORIGIN without a path');
  if (!admin?.trim() || admin.length > 96) throw Error('Invalid CONSOLE_ADMIN_ID');
  const parts = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(passwordHash);
  if (!parts) throw Error('Invalid CONSOLE_PASSWORD_HASH');
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const sessions = new Map();
  let attempts = [];
  let verifying = false;

  return async function authorize(req, res, send) {
    const reject = () => { send(403, { code: 'FORBIDDEN' }); return false; };
    // Trust only the same-host TLS terminator and the configured canonical host.
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== url.host ||
        req.headers['x-forwarded-proto'] !== 'https' ||
        ((req.method === 'POST' || req.headers.origin) && req.headers.origin !== origin)) return reject();

    const redirect = path => {
      res.writeHead(303, { Location: path });
      res.end();
      return false;
    };
    const login = (status, message = '') => {
      send(status, loginPage.replace('<!--error-->', message), 'text/html');
      return false;
    };
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (now >= session.expires || now - session.active >= idle) sessions.delete(id);
    }
    const id = req.headers.cookie?.match(/(?:^|;\s*)__Host-tenapi-console=([a-f0-9]{64})(?:;|$)/)?.[1];
    const session = sessions.get(id);
    if (req.url === '/console/login') {
      if (req.method === 'GET') return session ? redirect('/console') : login(200);
      if (req.method !== 'POST') return reject();
      const form = await readLogin(req).catch(() => null);
      if (!form) return login(400, '로그인 양식을 확인하세요.');
      const start = Date.now();
      attempts = attempts.filter(time => start - time < 10 * 60_000);
      if (verifying || attempts.length >= 8) return login(429, '로그인 요청이 많습니다. 잠시 후 다시 시도하세요.');
      verifying = true;
      attempts.push(start);
      try {
        const actual = await derive(form.get('password') ?? '', salt, 32, options);
        if (!timingSafeEqual(actual, expected) || form.get('admin') !== admin) {
          return login(401, '아이디 또는 비밀번호를 확인하세요.');
        }
      } catch {
        return login(503, '로그인을 처리할 수 없습니다.');
      } finally {
        verifying = false;
      }
      attempts = [];
      sessions.delete(id);
      if (sessions.size >= 100) sessions.delete(sessions.keys().next().value);
      const token = randomBytes(32).toString('hex');
      sessions.set(token, { active: start, expires: start + lifetime });
      res.setHeader('Set-Cookie', cookie + '=' + token + '; ' + attributes);
      return redirect('/console');
    }
    if (req.url === '/console/logout' && req.method === 'POST') {
      sessions.delete(id);
      res.setHeader('Set-Cookie', cookie + '=; Max-Age=0; ' + attributes);
      return redirect('/console/login');
    }
    if (req.method === 'GET' && req.url === '/console/style.css') return true;
    if (!session) {
      if (req.method === 'GET' && ['/console', '/console/'].includes(req.url)) return redirect('/console/login');
      send(401, { code: 'LOGIN_REQUIRED' });
      return false;
    }
    session.active = now;
    return true;
  };
}
