import 'reflect-metadata';
import { INestApplication, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ApiEnvelopeInterceptor, ApiExceptionFilter, requestId, validationPipe } from './common/http';
export function configureApp(app: INestApplication): void {
  app.use(requestId);
  app.setGlobalPrefix('api/v1', { exclude: [
    { path: '/', method: RequestMethod.GET },
    { path: 'health/live', method: RequestMethod.GET },
    { path: 'health/ready', method: RequestMethod.GET }
  ] });
  app.useGlobalPipes(validationPipe());
  app.useGlobalInterceptors(new ApiEnvelopeInterceptor());
  app.useGlobalFilters(new ApiExceptionFilter());
  // CORS remains disabled; first integration is Next.js server-to-server.
}
export function openApi(app: INestApplication): OpenAPIObject {
  const document = SwaggerModule.createDocument(app, new DocumentBuilder()
    .setTitle('Platform API').setVersion('1.0')
    .setDescription('MySQL 9.4 schema mapped; DDK-004 read implemented but unreleased. Production business calls currently return 401 until authentication is approved. Readiness remains 503. Other API/model contracts are pending.')
    .build());
  document.openapi = '3.1.0';
  return document;
}
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  return app;
}
