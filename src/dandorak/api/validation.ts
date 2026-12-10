import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { JsonValue, canonicalJson } from '../domain/idempotency';
import { RequestWithId } from '../../common/http';
export { z };
export const id = z
  .union([
    z.string().regex(/^[1-9]\d{0,19}$/),
    z.number().int().positive().safe().transform(String),
  ])
  .refine((value) => /^\d+$/.test(value) && BigInt(value) <= 18446744073709551615n);
export const money = z.union([
  z.string().regex(/^(0|[1-9]\d*)$/),
  z.number().int().nonnegative().safe().transform(String),
]);
export const signedMoney = z.union([
  z.string().regex(/^-?(0|[1-9]\d*)$/),
  z.number().int().safe().transform(String),
]);
export const date = z.iso.date();
export const dateTime = z.iso.datetime({ offset: true, local: true });
export const pageFields = {
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};
export const pageQuery = z.object(pageFields).strict();
export const dayQuery = z.object({ date, ...pageFields }).strict();
export const rangeQuery = z
  .object({ startDate: date, endDate: date, ...pageFields })
  .strict()
  .refine((v) => {
    const days = (Date.parse(v.endDate) - Date.parse(v.startDate)) / 86400000;
    return days >= 0 && days <= 366;
  });
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const pending: Array<[unknown, number]> = [[input, 0]];
  let nodes = 0;
  while (pending.length) {
    const [value, depth] = pending.pop()!;
    if (depth > 32 || ++nodes > 20000) throw new BadRequestException();
    if (value && typeof value === 'object')
      for (const v of Object.values(value)) pending.push([v, depth + 1]);
  }
  const result = schema.safeParse(input);
  if (!result.success) throw new BadRequestException();
  return result.data;
}
export function actor(request: RequestWithId) {
  const principal = request.principal;
  if (!principal?.user.role || !principal.service.allowedDomains.includes('dandorak'))
    throw new UnauthorizedException();
  return principal;
}
export function admin(request: RequestWithId): void {
  if (actor(request).user.role !== 'ADMIN') throw new ForbiddenException();
}
export function owner(request: RequestWithId, phone: unknown): void {
  const principal = actor(request);
  if (
    (principal.user.role !== 'ADMIN' &&
      String(principal.user.phone ?? '').replace(/\D/g, '') !==
        String(phone ?? '').replace(/\D/g, '')) ||
    (principal.user.role !== 'ADMIN' && !String(principal.user.phone ?? '').replace(/\D/g, ''))
  )
    throw new ForbiddenException();
}
export function version(value: unknown): string {
  const normalize = (item: unknown): JsonValue => {
    if (Buffer.isBuffer(item)) return { $binary: item.toString('base64') };
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === 'object')
      return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, normalize(v)]));
    return (item ?? null) as JsonValue;
  };
  return createHash('sha256')
    .update(canonicalJson(normalize(value)))
    .digest('hex');
}

export function match(request: RequestWithId, actual: unknown): void {
  const expected = request.headers['if-match'];
  if (typeof expected !== 'string') throw new BadRequestException();
  if (expected.replace(/^"|"$/g, '') !== version(actual)) throw new ConflictException();
}
export function sqlTime(value: string): string {
  if (/[zZ]|[+-]\d\d:\d\d$/.test(value)) {
    const instant = new Date(value);
    return new Date(instant.getTime() + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  }
  return value.replace('T', ' ').slice(0, 19);
}
export function intRange(value: string, minimum: bigint, maximum: bigint): string {
  const number = BigInt(value);
  if (number < minimum || number > maximum) throw new UnprocessableEntityException();
  return value;
}

export function businessAccess(request: RequestWithId, businessId: string): void {
  if (!actor(request).service.businessIds?.includes(businessId)) throw new ForbiddenException();
}
