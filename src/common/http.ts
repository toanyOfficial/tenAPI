import { ArgumentsHost, Catch, ExceptionFilter, HttpException, ValidationPipe } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Request, Response, NextFunction } from 'express';

export type RequestWithId = Request & { requestId?: string };
export function requestId(req: RequestWithId, res: Response, next: NextFunction): void {
  // Server-generated ID: never trust an external identity/correlation header.
  req.requestId = randomUUID();
  res.setHeader('X-Request-ID', req.requestId);
  next();
}
export function validationPipe(): ValidationPipe {
  return new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false } });
}
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const res = context.getResponse<Response>();
    const req = context.getRequest<RequestWithId>();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const codes: Record<number, string> = { 400: 'INVALID_REQUEST', 401: 'UNAUTHENTICATED',
      403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 503: 'NOT_READY' };
    // Deliberately omit exception strings, bodies, query params and credentials.
    res.status(status).json({ error: { code: codes[status] ?? 'REQUEST_FAILED',
      message: status >= 500 ? 'Service unavailable' : 'Request rejected',
      requestId: req.requestId } });
  }
}
