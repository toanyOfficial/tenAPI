import {
  ArgumentsHost,
  CallHandler,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  NestInterceptor,
  StreamableFile,
  ValidationPipe,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { VerifiedPrincipal } from '../auth/auth';
import { DomainError } from '../dandorak/domain/errors';
import { randomUUID } from 'node:crypto';
import { Request, Response, NextFunction } from 'express';

export type RequestWithId = Request & { requestId?: string; principal?: VerifiedPrincipal };
export function requestId(req: RequestWithId, res: Response, next: NextFunction): void {
  // Server-generated ID: never trust an external identity/correlation header.
  req.requestId = randomUUID();
  res.setHeader('X-Request-ID', req.requestId);
  const started = performance.now();
  res.once('finish', () => {
    if (process.env.NODE_ENV === 'production')
      console.info(
        JSON.stringify({
          event: 'request',
          requestId: req.requestId,
          status: res.statusCode,
          serviceId: req.principal?.service.id,
          durationMs: Math.round(performance.now() - started),
        })
      );
  });
  next();
}
export function validationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
  });
}
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const res = context.getResponse<Response>();
    const req = context.getRequest<RequestWithId>();
    const status =
      error instanceof DomainError
        ? error.status
        : error instanceof HttpException
          ? error.getStatus()
          : 500;
    const codes: Record<number, string> = {
      400: 'INVALID_REQUEST',
      401: 'UNAUTHENTICATED',
      403: 'FORBIDDEN',
      413: 'PAYLOAD_TOO_LARGE',
      404: 'NOT_FOUND',
      409: 'CONFLICT',
      422: 'BUSINESS_VALIDATION',
      429: 'RATE_LIMITED',
      500: 'INTERNAL_ERROR',
      503: 'NOT_READY',
    };
    // Deliberately omit exception strings, bodies, query params and credentials.
    res.status(status).json({
      error: {
        code: error instanceof DomainError ? error.code : (codes[status] ?? 'REQUEST_FAILED'),
        message: status >= 500 ? 'Service unavailable' : 'Request rejected',
      },
      requestId: req.requestId,
    });
  }
}

/** JSON business responses only; files must bypass this via their dedicated transport adapter. */
export class ApiEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<RequestWithId>();
    if (!req.path.startsWith('/api/v1/')) return next.handle();
    return next
      .handle()
      .pipe(
        map((data: unknown) =>
          data instanceof StreamableFile ? data : { data, requestId: req.requestId }
        )
      );
  }
}
