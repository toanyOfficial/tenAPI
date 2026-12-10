import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthenticationGuard } from './auth/auth';
import { DatabaseReadiness } from './database/database';
import { HealthController, ReadinessService } from './health/health';
import { DandorakModule } from './dandorak/dandorak.module';
@Module({ imports: [DandorakModule], controllers: [HealthController],
  providers: [DatabaseReadiness, ReadinessService, { provide: APP_GUARD, useClass: AuthenticationGuard }] })
export class AppModule {}
