import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { parse as parseEnv } from 'dotenv';
import { Test } from '@nestjs/testing';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/application';
import { verifyPassword, validPasswordHash, validPasswordSetting } from '../src/console/password';
import { ConsoleSessionStore } from '../src/console/session-store';

const secret = 'test-session-secret-'.repeat(3);
const password = 'console-test-password';
const hash = 'hmac-sha256:' + createHmac('sha256', secret).update(password).digest('hex');
function csrf(html: string): string { const match = /(?:name="csrf" value|data-csrf)="([a-f0-9]{64})"/.exec(html); assert.ok(match); return match[1]!; }
async function fixture(configured = true, stored = hash) {
  process.env.ADMIN_ID = configured ? 'operator' : '';
  process.env.ADMIN_PASSWORD = configured ? stored : '';
  process.env.SESSION_SECRET = configured ? secret : '';
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication({ logger: false });
  configureApp(app); await app.listen(0, '127.0.0.1');
  return app;
}
async function login(app: Awaited<ReturnType<typeof fixture>>, plain = password) {
  const agent = supertest.agent(app.getHttpServer());
  const form = await agent.get('/console/login').expect(200);
  const before = form.headers['set-cookie']?.[0];
  const response = await agent.post('/console/login').type('form').send({ csrf: csrf(form.text), admin_id: 'operator', admin_password: plain }).expect(303);
  assert.notEqual(response.headers['set-cookie']?.[0]?.split(';')[0], before?.split(';')[0]);
  const page = await agent.get('/console').expect(200);
  return { agent, csrf: csrf(page.text), response };
}
test('console is closed without credentials while probes and the internal API stay independent', async () => {
  const app = await fixture(false);
  try {
    await supertest(app.getHttpServer()).get('/console/login').expect(503);
    await supertest(app.getHttpServer()).get('/health/live').expect(200);
    await supertest(app.getHttpServer()).get('/api/v1/dandorak/public/menu').expect(503);
  } finally { await app.close(); }
});
test('server sessions protect UI and its BFF; CSRF, regeneration, failure flash and logout work', async () => {
  const app = await fixture();
  try {
    const agent = supertest.agent(app.getHttpServer());
    await agent.get('/console').expect(302).expect('Location', '/console/login');
    await agent.get('/console/api/catalog').expect(401);
    const form = await agent.get('/console/login').expect(200);
    assert.match(form.headers['content-security-policy']!, /frame-ancestors 'none'/);
    await agent.post('/console/login').type('form').send({admin_id:'operator',admin_password:password}).expect(403);
    await agent.post('/console/login').type('form').send({csrf:csrf(form.text),admin_id:'operator',admin_password:'wrong'}).expect(303);
    assert.match((await agent.get('/console/login')).text, /아이디 또는 비밀번호를 다시/);
    assert.ok(!(await agent.get('/console/login')).text.includes('아이디 또는 비밀번호를 다시'));
    const logged = await login(app);
    const cookies = logged.response.headers['set-cookie']![0]!;
    assert.match(cookies,/HttpOnly/);assert.match(cookies,/SameSite=Lax/);assert.match(cookies,/Path=\/console/);assert.ok(!cookies.includes('Expires='));
    await logged.agent.get('/console/login').expect(302).expect('Location','/console');
    await logged.agent.post('/console/logout').expect(403);
    await logged.agent.post('/console/logout').set('X-CSRF-Token',logged.csrf).expect(303);
    await logged.agent.get('/console/api/catalog').expect(401);
    await supertest(app.getHttpServer()).get('/console/api/catalog').set('Cookie',cookies.split(';')[0]!).expect(401);
  } finally { await app.close(); }
});
test('console forwards only registered operations to loopback, uses real responses and requires write confirmation', async () => {
  const app = await fixture();
  try {
    const logged = await login(app);
    const catalog = await logged.agent.get('/console/api/catalog').expect(200);
    assert.equal(catalog.body.entries.filter((e: {id:string})=>e.id.startsWith('DDK-')).length,118);
    assert.equal(catalog.body.entries.filter((e: {id:string})=>e.id.startsWith('JOB-')).length,9);
    const result = await logged.agent.post('/console/api/execute').set('X-CSRF-Token',logged.csrf).send({operationId:'DDK-133'}).expect(200);
    assert.equal(result.body.status,503);assert.equal(result.body.body.error.code,'NOT_READY');assert.ok(result.body.requestId);
    const status = await logged.agent.get('/console/api/status').expect(200);assert.deepEqual(status.body,{live:200,ready:503});
    await logged.agent.post('/console/api/execute').send({operationId:'DDK-133'}).expect(403);
    await logged.agent.post('/console/api/execute').set('Origin','https://different.example').set('X-CSRF-Token',logged.csrf).send({operationId:'DDK-133'}).expect(403);
    for (const input of [{operationId:'http://external.invalid/'},{operationId:'DDK-133',url:'http://external.invalid/'},{operationId:'DDK-064',body:{}},{operationId:'DDK-056',path:{id:'..'}}]) {
      await logged.agent.post('/console/api/execute').set('X-CSRF-Token',logged.csrf).send(input).expect(400);
    }
    // The confirmation gates the UI, then the real API still rejects invalid business data.
    const invalid = await logged.agent.post('/console/api/execute').set('X-CSRF-Token',logged.csrf).send({operationId:'DDK-064',body:{admin:true},confirmation:true,idempotencyKey:'test-console-invalid'}).expect(200);
    assert.equal(invalid.body.status,400);
    const text = JSON.stringify(catalog.body);assert.ok(!text.includes(secret));assert.ok(!text.includes(hash));
  } finally { await app.close(); }
});
test('HTTPS forwarded by a local UI proxy sets Secure cookies without exposing the business API', async () => {
  const app = await fixture();
  try {
    const response = await supertest(app.getHttpServer()).get('/console/login').set('X-Forwarded-Proto','https').expect(200);
    assert.match(response.headers['set-cookie']![0]!,/Secure/);
    await supertest(app.getHttpServer()).get('/api/v1/dandorak/public/menu').set('X-Forwarded-Proto','https').expect(403);
  } finally { await app.close(); }
});
test('repeated failed logins are bounded for the single shared administrator', async () => {
  const app = await fixture();
  try {
    const agent = supertest.agent(app.getHttpServer());const form=await agent.get('/console/login');const token=csrf(form.text);
    for(let i=0;i<8;i++)await agent.post('/console/login').type('form').send({csrf:token,admin_id:'operator',admin_password:'wrong'}).expect(303);
    await agent.post('/console/login').type('form').send({csrf:token,admin_id:'operator',admin_password:password}).expect(429);
  } finally { await app.close(); }
});
test('CLI hashes a password from stdin; scrypt and compatible HMAC verify alongside explicit plaintext compatibility', async () => {
  const child=spawn(process.execPath,['scripts/hash-admin-password.mjs'],{stdio:['pipe','pipe','pipe']});
  let output='';child.stdout.on('data',chunk=>output+=String(chunk));child.stdin.end(password+'\n');const [code]=await once(child,'exit');assert.equal(code,0);
  assert.ok(validPasswordHash(output.trim()));assert.equal(await verifyPassword(password,output.trim(),secret),true);assert.equal(await verifyPassword('incorrect',output.trim(),secret),false);
  assert.equal(await verifyPassword(password,hash,secret),true);assert.equal(await verifyPassword(password,hash,'changed-secret'),false);assert.equal(await verifyPassword(password,password,secret),true);
});
test('server session store expires idle sessions and evicts old sessions within a fixed memory bound', () => {
  const store = new ConsoleSessionStore();const original=Date.now;let now=1000;
  Date.now=()=>now;
  try {
    const value={cookie:{}} as import('express-session').SessionData;
    for(let i=0;i<2001;i++)store.set(String(i),value);
    store.get('0',(error,value)=>{assert.equal(error,null);assert.equal(value,null);});
    store.get('2000',(error,value)=>{assert.equal(error,null);assert.ok(value);});
    now+=31*60*1000;store.get('2000',(error,value)=>{assert.equal(error,null);assert.equal(value,null);});
  } finally {Date.now=original;}
});

test('quoted legacy plaintext containing # enables console login without weakening malformed-hash rejection', async () => {
  const plain = 'legacy-sample@#';
  const config = parseEnv("ADMIN_PASSWORD='" + plain + "'\n");
  assert.equal(config.ADMIN_PASSWORD, plain);
  assert.notEqual(parseEnv('ADMIN_PASSWORD=' + plain).ADMIN_PASSWORD, plain);
  assert.equal(validPasswordSetting(config.ADMIN_PASSWORD!), true);
  assert.equal(await verifyPassword('different-value', plain, secret), false);
  for (const value of ['', '  ', 'line\nbreak', 'scrypt:broken', 'hmac-sha256:broken', 'HMAC-SHA256:broken']) {
    assert.equal(validPasswordSetting(value), false);
    assert.equal(await verifyPassword(value, value, secret), false);
  }
  const app = await fixture(true, config.ADMIN_PASSWORD!);
  try {
    const logged = await login(app, plain);
    await logged.agent.get('/console/api/catalog').expect(200);
    const page = await logged.agent.get('/console').expect(200);
    assert.ok(!page.text.includes(plain));
  } finally { await app.close(); }
});
