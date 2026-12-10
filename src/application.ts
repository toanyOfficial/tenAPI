import 'reflect-metadata';
import { INestApplication, RequestMethod } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ApiExceptionFilter, requestId, validationPipe } from './common/http';
export function configureApp(app: INestApplication): void {
  app.use(requestId);
  app.setGlobalPrefix('api/v1', { exclude: [
    { path: '/', method: RequestMethod.GET },
    { path: 'health/live', method: RequestMethod.GET },
    { path: 'health/ready', method: RequestMethod.GET }
  ] });
  app.useGlobalPipes(validationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  // CORS remains disabled; first integration is Next.js server-to-server.
}
export function openApi(app: INestApplication): OpenAPIObject {
  return SwaggerModule.createDocument(app, new DocumentBuilder()
    .setTitle('Platform API').setVersion('1.0')
    .setDescription('Foundation only. Dandorak resources and security scheme await approved contracts. Readiness is 503 until DB/schema/auth integration is implemented.')
    .build());
}
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  return app;
}
