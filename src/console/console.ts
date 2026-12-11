import { INestApplication } from '@nestjs/common';
import { OpenAPIObject } from '@nestjs/swagger';
import { Request, Response, Router, NextFunction, static as staticFiles, urlencoded } from 'express';
import session from 'express-session';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { z } from 'zod';
import { isLoopback } from '../internal/request-context';
import { implementedContracts } from '../dandorak/api/contract';
import { specification } from '../dandorak/spec/catalog';
import { ConsoleSessionStore } from './session-store';
import { equalText, validPasswordSetting, verifyPassword } from './password';
import { consolePage, loginPage } from './views';

declare module 'express-session' {
  interface SessionData { consoleAdmin?: string; csrf?: string; loginAt?: number; lastActiveAt?: number; loginError?: boolean; }
}
const token = (): string => randomBytes(32).toString('hex');
const payload = z.object({
  operationId: z.string().max(80),
  path: z.record(z.string(), z.string().max(256)).default({}),
  query: z.record(z.string(), z.string().max(2048)).default({}),
  body: z.json().optional(),
  ifMatch: z.string().max(256).optional(),
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,128}$/).optional(),
  confirmation: z.boolean().default(false),
}).strict();
interface Entry { id: string; path: string; method: string; title: string; domain: string; mutation: boolean; parameters: unknown[]; body?: unknown; description: string; }
const jsonError = (res: Response, status: number, message: string): void => { res.status(status).json({ error: { message } }); };

export function installConsole(app: INestApplication, document: () => OpenAPIObject): void {
  // Browser navigation and the deploy tool share /. Redirect only explicit HTML
  // requests; curl's */* and JSON probes must keep the original readiness status.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' && req.path === '/') {
      res.vary('Accept');
      const explicitHtml = /(?:^|,)\s*text\/html(?:\s*;|\s*,|\s*$)/i.test(req.headers.accept ?? '');
      if (explicitHtml && req.accepts(['html', 'json']) === 'html' && isLoopback(req.socket.remoteAddress)) {
        res.set('Cache-Control', 'no-store');
        res.redirect(302, '/console');
        return;
      }
    }
    next();
  });
  const router = Router();
  router.use((req, res, next) => {
    if (!isLoopback(req.socket.remoteAddress)) { jsonError(res, 403, '허용되지 않은 접속입니다.'); return; }
    res.set({
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    });
    next();
  });
  router.use('/assets', staticFiles(join(__dirname, '../assets/console'), { index: false, fallthrough: false, maxAge: 0 }));
  const adminId = process.env.ADMIN_ID ?? '';
  const password = process.env.ADMIN_PASSWORD ?? '';
  const secret = process.env.SESSION_SECRET ?? '';
  const configured = /^[^\r\n\0]{1,96}$/.test(adminId) && validPasswordSetting(password) && Buffer.byteLength(secret) >= 32;
  // Missing console credentials close only the UI; DB readiness and internal business APIs stay independent.
  router.use((_req, res, next) => {
    if (!configured) { res.status(503).type('html').send('<!doctype html><html lang="ko"><meta charset="utf-8"><title>콘솔 설정 필요</title><h1>콘솔 로그인이 아직 설정되지 않았습니다.</h1><p>서버 관리자에게 관리자 계정 설정을 요청하세요.</p></html>'); return; }
    next();
  });
  router.use(urlencoded({ extended: false, limit: '8kb', parameterLimit: 5 }));
  if (configured) router.use(session({
    name: 'TENAPI_CONSOLE_SESSION', secret, store: new ConsoleSessionStore(),
    resave: false, saveUninitialized: false, proxy: true,
    cookie: { path: '/console', httpOnly: true, sameSite: 'lax', secure: 'auto' },
  }));
  router.use((req, _res, next) => {
    const now = Date.now();
    if (req.session.consoleAdmin && (now - (req.session.loginAt ?? 0) >= 8 * 60 * 60 * 1000 || now - (req.session.lastActiveAt ?? 0) >= 30 * 60 * 1000)) {
      req.session.regenerate(error => { if (error) next(error); else { req.session.csrf = token(); next(); } });
      return;
    }
    if (!req.session.csrf) req.session.csrf = token();
    if (req.session.consoleAdmin) req.session.lastActiveAt = now;
    next();
  });
  const csrf = (req: Request, res: Response, next: NextFunction): void => {
    const value: unknown = req.headers['x-csrf-token'] ?? req.body?.csrf;
    const origin = req.headers.origin;
    let sameOrigin = true;
    try { if (origin) sameOrigin = new URL(origin).host === req.headers.host; } catch { sameOrigin = false; }
    if (!sameOrigin || typeof value !== 'string' || !req.session.csrf || !equalText(value, req.session.csrf)) { jsonError(res, 403, '요청 확인 정보가 만료되었습니다. 화면을 새로고침해 주세요.'); return; }
    next();
  };
  router.get('/login', (req, res) => {
    if (req.session.consoleAdmin) { res.redirect(302, '/console'); return; }
    const failed = req.session.loginError === true;
    delete req.session.loginError;
    res.type('html').send(loginPage(req.session.csrf!, failed));
  });
  let failureCount = 0;
  let windowStartedAt = Date.now();
  router.post('/login', csrf, async (req, res, next) => {
    try {
      if (Date.now() - windowStartedAt >= 10 * 60 * 1000) { failureCount = 0; windowStartedAt = Date.now(); }
      if (failureCount >= 8) { jsonError(res, 429, '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.'); return; }
      const id: unknown = req.body?.admin_id;
      const plain: unknown = req.body?.admin_password;
      failureCount++;
      // Verify the password even for a wrong ID; never expose which field was wrong.
      const valid = typeof id === 'string' && typeof plain === 'string' && plain.length <= 1024 && await verifyPassword(plain, password, secret);
      if (!valid || !equalText(String(id), adminId)) {
        req.session.loginError = true;
        req.session.save(error => error ? next(error) : res.redirect(303, '/console/login'));
        return;
      }
      failureCount = 0;
      req.session.regenerate(error => {
        if (error) { next(error); return; }
        req.session.consoleAdmin = adminId;
        req.session.csrf = token();
        req.session.loginAt = req.session.lastActiveAt = Date.now();
        req.session.save(error => error ? next(error) : res.redirect(303, '/console'));
      });
    } catch (error) { next(error); }
  });
  router.use((req, res, next) => {
    if (!req.session.consoleAdmin) {
      if (req.path.startsWith('/api/')) jsonError(res, 401, '로그인이 필요합니다.');
      else res.redirect(302, '/console/login');
      return;
    }
    next();
  });
  router.post('/logout', csrf, (req, res, next) => {
    req.session.destroy(error => {
      if (error) { next(error); return; }
      res.clearCookie('TENAPI_CONSOLE_SESSION', { path: '/console', httpOnly: true, sameSite: 'lax' });
      res.redirect(303, '/console/login');
    });
  });
  router.get('/', (req, res) => res.type('html').send(consolePage(req.session.csrf!, req.session.consoleAdmin!)));
  let cached: { entries: Entry[]; schemas: unknown } | undefined;
  const catalog = () => {
    if (cached) return cached;
    const api = document();
    const entries: Entry[] = [];
    for (const [path, item] of Object.entries(api.paths)) {
      for (const method of ['get', 'post', 'patch', 'put', 'delete'] as const) {
        const operation = item?.[method];
        if (!operation?.operationId || !/^(DDK|JOB)-\d{3}/.test(operation.operationId)) continue;
        const baseId = operation.operationId.slice(0, 7);
        const spec = [...specification.apis, ...specification.jobs].find(entry => entry.id === baseId);
        let body = operation.requestBody && 'content' in operation.requestBody ? operation.requestBody.content['application/json']?.schema : undefined;
        if (body && 'oneOf' in body) {
          const jsonBranch = body.oneOf?.find(branch => 'properties' in branch && branch.properties?.fileBase64);
          if (jsonBranch) body = jsonBranch;
        }
        entries.push({ id: operation.operationId, path, method: method.toUpperCase(), title: operation.summary ?? baseId, domain: spec && 'domain' in spec ? String(spec.domain) : '내부 작업', mutation: implementedContracts.get(baseId)?.mutation ?? false, parameters: operation.parameters ?? [], ...(body ? { body } : {}), description: spec?.requirements ?? '' });
      }
    }
    entries.sort((left, right) => left.id.localeCompare(right.id));
    cached = { entries, schemas: api.components?.schemas ?? {} };
    return cached;
  };
  const baseUrl = (): string => {
    const address = app.getHttpServer().address() as import('node:net').AddressInfo | null;
    if (!address?.port) throw new Error('API not listening');
    return 'http://127.0.0.1:' + address.port;
  };
  router.get('/api/catalog', (_req, res) => res.json(catalog()));
  router.get('/api/status', async (_req, res, next) => {
    try {
      const check = async (path: string) => {
        try { const response = await fetch(baseUrl() + path, { signal: AbortSignal.timeout(5000), redirect: 'error' }); await response.arrayBuffer(); return response.status; }
        catch { return 503; }
      };
      const [live, ready] = await Promise.all([check('/health/live'), check('/health/ready')]);
      res.json({ live, ready });
    } catch (error) { next(error); }
  });
  router.post('/api/execute', csrf, async (req, res, next) => {
    try {
      const parsed = payload.safeParse(req.body);
      if (!parsed.success) { jsonError(res, 400, '입력값 형식을 확인해 주세요.'); return; }
      const input = parsed.data;
      const entry = catalog().entries.find(entry => entry.id === input.operationId);
      if (!entry) { jsonError(res, 400, '등록된 API만 테스트할 수 있습니다.'); return; }
      if (entry.mutation && (!input.confirmation || !input.idempotencyKey)) { jsonError(res, 400, '실제 데이터 변경 확인과 중복 방지 키가 필요합니다.'); return; }
      let path = entry.path;
      const required = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]!);
      if (required.some(name => !input.path[name]) || Object.keys(input.path).some(name => !required.includes(name))) { jsonError(res, 400, '주소의 필수 값을 입력해 주세요.'); return; }
      for (const name of required) path = path.replace('{' + name + '}', encodeURIComponent(input.path[name]!));
      const url = new URL(baseUrl() + path);
      // URL normalization must never turn an encoded resource value into a different route.
      if (url.pathname !== path) { jsonError(res, 400, '주소 값을 확인해 주세요.'); return; }
      for (const [key, value] of Object.entries(input.query)) url.searchParams.set(key, value);
      const headers: Record<string, string> = { 'X-Internal-Client': 'tenapi-console', 'X-Actor-Id': 'console:' + adminId, 'X-Actor-Role': 'ADMIN', 'Content-Type': 'application/json' };
      if (input.idempotencyKey) headers['Idempotency-Key'] = input.idempotencyKey;
      if (input.ifMatch) headers['If-Match'] = input.ifMatch;
      const started = performance.now();
      const response = await fetch(url, { method: entry.method, headers, ...(entry.method !== 'GET' && input.body !== undefined ? { body: JSON.stringify(input.body) } : {}), redirect: 'error', signal: AbortSignal.timeout(20000) });
      const reader = response.body?.getReader();
      const chunks: Buffer[] = [];
      let size = 0;
      if (reader) for (;;) {
        const result = await reader.read();
        if (result.done) break;
        size += result.value.byteLength;
        if (size > 12 * 1024 * 1024) { await reader.cancel(); jsonError(res, 413, '응답이 화면 표시 한도를 초과했습니다. 조회 범위를 줄여 주세요.'); return; }
        chunks.push(Buffer.from(result.value));
      }
      const data = Buffer.concat(chunks);
      const type = response.headers.get('content-type') ?? 'application/octet-stream';
      const result = { status: response.status, durationMs: Math.round(performance.now() - started), requestId: response.headers.get('x-request-id'), contentType: type };
      // Binary/HTML responses are downloads, never embedded executable markup.
      if (type.includes('application/json')) {
        let body: unknown;
        try { body = JSON.parse(data.toString('utf8')); } catch { body = { error: { message: '응답 형식을 확인할 수 없습니다.' } }; }
        res.json({ ...result, body });
      } else res.json({ ...result, file: { base64: data.toString('base64'), name: type.includes('spreadsheet') ? 'tenapi-result.xlsx' : 'tenapi-result.txt' } });
    } catch (error) { next(error); }
  });
  router.use((_req, res) => jsonError(res, 404, '페이지를 찾을 수 없습니다.'));
  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (!res.headersSent) jsonError(res, (error as { status?: number })?.status === 413 ? 413 : 503, '요청을 완료하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요.');
  });
  app.use('/console', router);
}
