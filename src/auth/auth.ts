import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
const PUBLIC = 'platform.public';
export const Public = (): MethodDecorator => SetMetadata(PUBLIC, true);
// Verified identity must be produced by the future approved auth adapter, never request DTOs.
export interface VerifiedPrincipal {
  service: { id: string; allowedDomains: readonly string[] };
  user: { subject: string; issuer: string };
}
export interface ObjectAuthorizer {
  assertRead(principal: VerifiedPrincipal, resource: { domain: string; id: string }): Promise<void>;
}
@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(context: ExecutionContext): boolean {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()])) return true;
    // No issuer, shared-secret protocol, or user delegation contract has been approved.
    throw new UnauthorizedException();
  }
}
