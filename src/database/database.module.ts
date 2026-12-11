import { Module } from '@nestjs/common';
import { configuredMysqlDatabase, MysqlDatabase } from './mysql';
import { DatabaseReadiness } from './database';
@Module({
  providers: [{ provide: MysqlDatabase, useFactory: configuredMysqlDatabase }, DatabaseReadiness],
  exports: [MysqlDatabase, DatabaseReadiness],
})
export class DatabaseModule {}
