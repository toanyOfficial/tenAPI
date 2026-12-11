import { createHash, createHmac, scrypt, timingSafeEqual } from 'node:crypto';

export function equalText(actual: string, expected: string): boolean {
  return timingSafeEqual(createHash('sha256').update(actual).digest(), createHash('sha256').update(expected).digest());
}
export function validPasswordHash(value: string): boolean {
  return /^hmac-sha256:[a-f0-9]{64}$/.test(value) || /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(value);
}
export async function verifyPassword(password: string, stored: string, secret: string): Promise<boolean> {
  if (stored.startsWith('hmac-sha256:')) {
    return equalText('hmac-sha256:' + createHmac('sha256', secret).update(password).digest('hex'), stored);
  }
  if (!/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(stored)) return false;
  const [, salt, hash] = stored.split(':');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, Buffer.from(salt!, 'hex'), 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key));
  });
  return timingSafeEqual(derived, Buffer.from(hash!, 'hex'));
}
