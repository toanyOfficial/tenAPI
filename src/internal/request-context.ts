import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { isIPv4 } from 'node:net';

const ADMINISTRATOR = 'internal.administrator';
export const RequiresAdministrator = (): MethodDecorator => SetMetadata(ADMINISTRATOR, true);
export interface InternalCaller {
  clientId: string;
  actorId: string;
  role: 'ADMIN' | 'CUSTOMER';
  phone?: string;
  clientProvided: boolean;
}
export type InternalRequest = Request & { internalCaller?: InternalCaller };
export function isLoopback(address: string | undefined): boolean {
  const value = address?.toLowerCase().replace(/^::ffff:/, '') ?? '';
  return value === '::1' || (isIPv4(value) && value.startsWith('127.'));
}
/** Unauthenticated metadata asserted by trusted applications on this host. Never forward browser headers. */
export function requestCaller(request: InternalRequest): InternalCaller {
  if (request.internalCaller) return request.internalCaller;
  const get = (name: string, limit: number): string | undefined => {
    const value = request.headers[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\r\n\0]/.test(value)) throw new BadRequestException();
    return value;
  };
  const client = get('x-internal-client', 64);
  if (client && !/^[A-Za-z0-9_-]+$/.test(client)) throw new BadRequestException();
  const actorId = get('x-actor-id', 128);
  const role = get('x-actor-role', 16);
  const phone = get('x-actor-phone', 32);
  if (actorId || role || phone) {
    if (!actorId || !['ADMIN', 'CUSTOMER'].includes(role ?? '')) throw new BadRequestException();
    if (role === 'CUSTOMER' && (!phone || !/\d/.test(phone))) throw new BadRequestException();
  }
  request.internalCaller = {
    clientId: client ?? 'internal',
    actorId: actorId ?? 'system',
    role: (role ?? 'ADMIN') as 'ADMIN' | 'CUSTOMER',
    ...(phone ? { phone } : {}),
    clientProvided: client !== undefined,
  };
  return request.internalCaller;
}
/** Writes and operation recovery need a stable namespace, not a secret or a registered project. */
export function writeCaller(request: InternalRequest): InternalCaller {
  const caller = requestCaller(request);
  if (!caller.clientProvided) throw new BadRequestException();
  return caller;
}
@Injectable()
export class LocalRequestGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<InternalRequest>();
    // Inspect the actual socket, never X-Forwarded-For or caller-provided IP headers.
    if (!isLoopback(request.socket.remoteAddress)) throw new ForbiddenException();
    // Direct local calls only. Do not accept requests advertised as forwarded by a proxy.
    if (['forwarded','x-forwarded-for','x-forwarded-host','x-forwarded-proto'].some(name => request.headers[name] !== undefined)) throw new ForbiddenException();
    if (request.path.startsWith('/api/v1/dandorak/')) {
      const caller = requestCaller(request);
      if (this.reflector.getAllAndOverride<boolean>(ADMINISTRATOR, [context.getHandler(), context.getClass()]) && caller.role !== 'ADMIN') throw new ForbiddenException();
    }
    return true;
  }
}
