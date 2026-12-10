import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import { ApiAuthentication } from '../src/auth/auth';
const secret = 'synthetic-unit-test-key-not-for-production-123456';
const env = {
  API_CLIENTS_JSON: JSON.stringify([
    { id: 'test-server', secret, domains: ['dandorak'], scopes: ['DDK-004'], roles: ['CUSTOMER'] },
  ]),
};
async function token(
  claims: Record<string, unknown> = {},
  key = secret,
  iat = Math.floor(Date.now() / 1000)
) {
  return new SignJWT({ role: 'CUSTOMER', phone: '01011112222', ...claims })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT', kid: 'test-server' })
    .setIssuer('test-server')
    .setAudience('tenAPI')
    .setSubject('opaque-user-id')
    .setJti('test-only-jti')
    .setIssuedAt(iat)
    .setExpirationTime(iat + 300)
    .sign(new TextEncoder().encode(key));
}
test('configured service signature validates issuer/audience/time and produces separate service/user identities', async () => {
  const auth = new ApiAuthentication(env);
  const identity = await auth.verify(await token());
  assert.equal(identity.service.id, 'test-server');
  assert.equal(identity.user.subject, 'opaque-user-id');
  assert.equal(identity.user.role, 'CUSTOMER');
  assert.equal(identity.user.phone, '01011112222');
  assert.deepEqual(identity.service.scopes, ['DDK-004']);
});
test('forged signature, service-disallowed admin role, missing customer identity and expired tokens fail closed', async () => {
  const auth = new ApiAuthentication(env);
  for (const value of [
    await token({}, 'different-test-signing-key-12345678901234567890'),
    await token({ role: 'ADMIN' }),
    await token({ phone: null }),
    await token({}, secret, Math.floor(Date.now() / 1000) - 600),
  ]) {
    await assert.rejects(auth.verify(value));
  }
  assert.equal(new ApiAuthentication({}).isConfigured(), false);
  await assert.rejects(new ApiAuthentication({}).verify(await token()));
  assert.throws(() => new ApiAuthentication({ API_CLIENTS_JSON: '[{"id":"x","secret":"short"}]' }));
});
