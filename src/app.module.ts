import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LocalRequestGuard } from './internal/request-context';
import { DatabaseModule } from './database/database.module';
import { HealthController, ReadinessService } from './health/health';
import { DandorakModule } from './dandorak/dandorak.module';
@Module({
  imports: [DatabaseModule, DandorakModule],
  controllers: [HealthController],
  providers: [ReadinessService, { provide: APP_GUARD, useClass: LocalRequestGuard }],
})
export class AppModule {}
