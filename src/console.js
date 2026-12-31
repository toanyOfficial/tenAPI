import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { directLocalRequest } from './api.js';
import { createAuth } from './console-auth.js';
import { normalize } from './menu.js';

const assets = new Map();
for (const [name, type] of [['index.html', 'text/html'], ['app.js', 'text/javascript'], ['style.css', 'text/css']]) {
  const path = name === 'index.html' ? '/console' : '/console/' + name;
  assets.set(path, { type, data: readFileSync(new URL('../assets/console/' + name, import.meta.url)) });
}

function port(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw Error('Invalid port');
  return n;
}

async function menuBody(req, imageIds) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 1024 * 1024) {
      req.resume();
      return null;
    }
    chunks.push(chunk);
  }
  const filters = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  if (!filters || typeof filters !== 'object' || Array.isArray(filters) || Object.hasOwn(filters, 'imageIds')) return null;
  const body = JSON.stringify({ ...filters, imageIds });
  return Buffer.byteLength(body) <= 1024 * 1024 ? body : null;
}

export function createConsole(apiPort, imageIds = [], credentials) {
  const authorize = credentials && createAuth(credentials);
  const base = 'http://127.0.0.1:' + port(apiPort);
  if (!normalize({ imageIds })) throw Error('Invalid CONSOLE_IMAGE_IDS');
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
    function send(status, value, type = 'application/json') {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' });
      res.end(type === 'application/json' ? JSON.stringify(value) : value);
    }
    if (authorize) {
      if (!await authorize(req, res, send)) return;
    } else if (!directLocalRequest(req)) return send(403, { code: 'LOCAL_ONLY' });
    const asset = assets.get(req.url === '/console/' ? '/console' : req.url);
    if (req.method === 'GET' && asset) return send(200, asset.data, asset.type);

    const health = req.method === 'GET' && req.url === '/console/api/health/db';
    const menu = req.method === 'POST' && req.url === '/console/api/v1/menu/query';
    const config = req.method === 'GET' && req.url === '/console/config';
    if (!health && !menu && !config) return send(404, { code: 'NOT_FOUND' });
    // Only same-origin console scripts can supply this header without a CORS preflight.
    if (req.headers['x-tenapi-console'] !== '1' ||
        (!authorize && req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
      return send(403, { code: 'LOCAL_ONLY' });
    }
    if (config) return send(200, { imageIds, apiPort, authenticated: !!authorize });
    let body;
    if (menu) {
      if (req.headers['content-type'] !== 'application/json') return send(415, { code: 'EXPECTED_JSON' });
      body = await menuBody(req, imageIds).catch(() => null);
      if (!body) return send(400, { code: 'INVALID_FILTERS' });
    }
    try {
      const result = await fetch(base + (health ? '/health/db' : '/v1/menu/query'), {
        method: req.method, headers: menu ? { 'Content-Type': 'application/json' } : {},
        body, redirect: 'error', signal: AbortSignal.timeout(15000)
      });
      send(result.status, await result.json());
    } catch {
      send(502, { code: 'API_UNAVAILABLE', message: 'API 서버 실행 상태와 PORT 설정을 확인하세요.' });
    }
  });
}

if (import.meta.main) {
  const apiPort = port(process.env.PORT ?? 3000);
  const uiPort = port(process.env.CONSOLE_PORT ?? 3901);
  if (apiPort === uiPort) throw Error('CONSOLE_PORT must differ from PORT');
  const remote = process.argv.includes('--https');
  if (!remote && process.env.CONSOLE_ORIGIN) throw Error('Use npm run console:https with CONSOLE_ORIGIN');
  const credentials = remote ? {
    origin: process.env.CONSOLE_ORIGIN,
    admin: process.env.CONSOLE_ADMIN_ID,
    passwordHash: process.env.CONSOLE_PASSWORD_HASH
  } : undefined;
  const server = createConsole(apiPort, JSON.parse(process.env.CONSOLE_IMAGE_IDS ?? '[]'), credentials);
  const origin = credentials?.origin ?? 'http://127.0.0.1:' + uiPort;
  server.listen(uiPort, '127.0.0.1', () => console.log(origin + '/console'));
}
