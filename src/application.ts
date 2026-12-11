import 'reflect-metadata';
import { json } from 'express';
import { INestApplication, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { installConsole } from './console/console';
import {
  ApiEnvelopeInterceptor,
  ApiExceptionFilter,
  requestId,
  validationPipe,
} from './common/http';
export function configureApp(app: INestApplication): void {
  app.getHttpAdapter().getInstance().set('trust proxy', false);
  app.use(requestId);
  app.use(json({ limit: '3mb', strict: true }));
  installConsole(app, () => openApi(app));
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'api/v1/health/ready', method: RequestMethod.GET },
      { path: '/', method: RequestMethod.GET },
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
    ],
  });
  app.useGlobalPipes(validationPipe());
  app.useGlobalInterceptors(new ApiEnvelopeInterceptor());
  app.useGlobalFilters(new ApiExceptionFilter());
  // CORS remains disabled; first integration is Next.js server-to-server.
}
export function openApi(app: INestApplication): OpenAPIObject {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('tenAPI — Dandorak')
      .setVersion('2.0')
      .setDescription(
        'Dandorak v2 data API. Loopback-only trusted internal API. Caller metadata is asserted by local applications; no server keys or per-API access list. Only implemented routes are published; see docs/dandorak-coverage.md for verified coverage.'
      )
      .build()
  );
  document.openapi = '3.1.0';
  return document;
}
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: false, bodyParser: false });
  configureApp(app);
  return app;
}
