import { AuthModule } from './auth/auth.module';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthenticationGuard } from './auth/auth';
import { DatabaseModule } from './database/database.module';
import { HealthController, ReadinessService } from './health/health';
import { DandorakModule } from './dandorak/dandorak.module';
@Module({
  imports: [AuthModule, DatabaseModule, DandorakModule],
  controllers: [HealthController],
  providers: [ReadinessService, { provide: APP_GUARD, useClass: AuthenticationGuard }],
})
export class AppModule {}
