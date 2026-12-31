import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { normalize, queryMenu } from './menu.js';

function authorized(req, token) {
  const match = /^Bearer +([^ ]+)$/i.exec(req.headers.authorization ?? '');
  if (!match || req.headersDistinct.authorization.length !== 1) return false;
  const actual = Buffer.from(match[1]);
  const expected = Buffer.from(token);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function readMenu(req) {
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 1024 * 1024) {
        req.resume();
        return null;
      }
      chunks.push(chunk);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return normalize(JSON.parse(text));
  } catch {
    return null;
  }
}

export function createApi(pool, { menuToken, healthToken }) {
  if (![menuToken, healthToken].every(t => typeof t === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.test(t))
      || menuToken === healthToken) throw new Error('Set distinct MENU_TOKEN and HEALTH_TOKEN');

  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    function send(status, body) {
      const json = JSON.stringify(body);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(json);
    }
    const fail = (status, code, message) => send(status, { ok: false, code, message });
    const health = req.url === '/health/db' && req.method === 'GET';
    const menu = req.url === '/v1/menu/query' && req.method === 'POST';
    if (!health && !menu) return fail(404, 'NOT_FOUND', 'Not found');
    if (!authorized(req, health ? healthToken : menuToken)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      return fail(401, 'UNAUTHORIZED', 'Unauthorized');
    }

    let input;
    if (menu) {
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return fail(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json');
      }
      input = await readMenu(req);
      if (!input) return fail(400, 'INVALID_REQUEST', 'Invalid request');
    }

    let db;
    try {
      db = await pool.getConnection();
      if (health) {
        await db.ping();
        return send(200, { ok: true });
      }
      send(200, await queryMenu(db, input));
    } catch {
      if (health) return send(503, { ok: false });
      if (!db) return fail(503, 'DB_UNAVAILABLE', 'Database unavailable');
      fail(500, 'MENU_QUERY_FAILED', 'Menu query failed');
    } finally {
      db?.release();
    }
  });
}
