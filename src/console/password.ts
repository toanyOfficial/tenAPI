import { createHash, createHmac, scrypt, timingSafeEqual } from 'node:crypto';

export function equalText(actual: string, expected: string): boolean {
  return timingSafeEqual(createHash('sha256').update(actual).digest(), createHash('sha256').update(expected).digest());
}
export function validPasswordHash(value: string): boolean {
  return /^hmac-sha256:[a-f0-9]{64}$/.test(value) || /^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(value);
}
/** Accept legacy plaintext, but never reinterpret a malformed hash as plaintext. */
export function validPasswordSetting(value: string): boolean {
  if (/^(?:scrypt|hmac-sha256):/i.test(value)) return validPasswordHash(value);
  return value.trim().length > 0 && value.length <= 1024 && !/[\r\n\0]/.test(value);
}
export async function verifyPassword(password: string, stored: string, secret: string): Promise<boolean> {
  if (!validPasswordSetting(stored)) return false;
  if (stored.startsWith('hmac-sha256:')) {
    return equalText('hmac-sha256:' + createHmac('sha256', secret).update(password).digest('hex'), stored);
  }
  if (!stored.startsWith('scrypt:')) return equalText(password, stored);
  const [, salt, hash] = stored.split(':');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, Buffer.from(salt!, 'hex'), 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key));
  });
  return timingSafeEqual(derived, Buffer.from(hash!, 'hex'));
}
