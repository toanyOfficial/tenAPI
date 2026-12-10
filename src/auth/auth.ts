import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { jwtVerify } from 'jose';
const PUBLIC = 'platform.public';
const ACCESS = 'platform.access';
export const Public = (): MethodDecorator => SetMetadata(PUBLIC, true);
export const ApiAccess = (id: string, admin = false, domain = 'dandorak'): MethodDecorator =>
  SetMetadata(ACCESS, { id, admin, domain });
export interface VerifiedPrincipal {
  service: {
    id: string;
    allowedDomains: readonly string[];
    scopes?: readonly string[];
    businessIds?: readonly string[];
  };
  user: { subject: string; issuer: string; role?: 'ADMIN' | 'CUSTOMER'; phone?: string };
}
export interface ObjectAuthorizer {
  assertRead(principal: VerifiedPrincipal, resource: { domain: string; id: string }): Promise<void>;
}
interface Client {
  businessIds?: string[];
  id: string;
  secret: string;
  scopes: string[];
  roles: string[];
  domains: string[];
}
export class ApiAuthentication {
  private readonly clients: Map<string, Client>;
  constructor(env: NodeJS.ProcessEnv = process.env) {
    const clients: unknown = env.API_CLIENTS_JSON ? JSON.parse(env.API_CLIENTS_JSON) : [];
    if (!Array.isArray(clients) || clients.length > 50)
      throw new Error('Invalid API client configuration');
    this.clients = new Map();
    for (const raw of clients as Client[]) {
      if (
        !raw ||
        typeof raw.id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(raw.id) ||
        typeof raw.secret !== 'string' ||
        Buffer.byteLength(raw.secret) < 32 ||
        !Array.isArray(raw.scopes) ||
        !raw.scopes.every((x) => /^[A-Z][A-Z0-9]{1,15}-\d{3}$/.test(x)) ||
        !Array.isArray(raw.roles) ||
        !raw.roles.length ||
        !raw.roles.every((x) => ['ADMIN', 'CUSTOMER'].includes(x)) ||
        !Array.isArray(raw.domains) ||
        !raw.domains.every((x) => typeof x === 'string') ||
        this.clients.has(raw.id)
      ) {
        throw new Error('Invalid API client configuration');
      }
      if (
        raw.businessIds !== undefined &&
        (!Array.isArray(raw.businessIds) ||
          raw.businessIds.some((id) => typeof id !== 'string' || !/^\d{1,20}$/.test(id)))
      )
        throw new Error('Invalid API client configuration');
      this.clients.set(raw.id, raw);
    }
  }
  isConfigured(): boolean {
    return this.clients.size > 0;
  }
  async verify(token: string): Promise<VerifiedPrincipal> {
    try {
      if (token.length > 8192) throw new Error();
      // Decode only the protected header to select a local configured key; never a URL/JWKS from the token.
      const header = JSON.parse(
        Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8')
      ) as { kid?: string; typ?: string; alg?: string };
      const client = this.clients.get(header.kid ?? '');
      if (!client || header.typ !== 'JWT' || header.alg !== 'HS256') throw new Error();
      const { payload } = await jwtVerify(token, new TextEncoder().encode(client.secret), {
        algorithms: ['HS256'],
        issuer: client.id,
        audience: 'tenAPI',
        maxTokenAge: '5m',
        clockTolerance: 5,
        requiredClaims: ['iat', 'exp', 'jti', 'sub'],
      });
      if (
        typeof payload.iat !== 'number' ||
        typeof payload.exp !== 'number' ||
        payload.exp - payload.iat > 300 ||
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        payload.sub.length > 128 ||
        payload.aud !== 'tenAPI' ||
        typeof payload.jti !== 'string' ||
        !payload.jti ||
        !client.roles.includes(String(payload.role))
      )
        throw new Error();
      const role = payload.role as 'ADMIN' | 'CUSTOMER';
      const phone =
        typeof payload.phone === 'string' && payload.phone.length <= 32 ? payload.phone : undefined;
      if (role === 'CUSTOMER' && !phone) throw new Error();
      return {
        service: {
          id: client.id,
          allowedDomains: [...client.domains],
          scopes: [...client.scopes],
          businessIds: [...(client.businessIds ?? [])],
        },
        user: { subject: payload.sub, issuer: client.id, role, ...(phone ? { phone } : {}) },
      };
    } catch {
      throw new UnauthorizedException();
    }
  }
}
@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: ApiAuthentication
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC, [context.getHandler(), context.getClass()])
    )
      return true;
    const request = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined>; principal?: VerifiedPrincipal }>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const principal = await this.auth.verify(authorization.slice(7));
    const access = this.reflector.getAllAndOverride<{ id: string; admin: boolean; domain: string }>(
      ACCESS,
      [context.getHandler(), context.getClass()]
    );
    if (
      !access ||
      !principal.service.allowedDomains.includes(access.domain) ||
      !principal.service.scopes?.includes(access.id) ||
      (access.admin && principal.user.role !== 'ADMIN')
    )
      throw new ForbiddenException();
    request.principal = principal;
    return true;
  }
}
