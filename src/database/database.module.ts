import { AuthModule } from '../auth/auth.module';
import { Module } from '@nestjs/common';
import { configuredMysqlDatabase, MysqlDatabase } from './mysql';
import { DatabaseReadiness } from './database';
@Module({
  imports: [AuthModule],
  providers: [{ provide: MysqlDatabase, useFactory: configuredMysqlDatabase }, DatabaseReadiness],
  exports: [MysqlDatabase, DatabaseReadiness],
})
export class DatabaseModule {}
