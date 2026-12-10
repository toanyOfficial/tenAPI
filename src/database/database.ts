import { Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { MysqlDatabase } from './mysql';
import { integrationStatus } from '../dandorak/spec/catalog';
export { schemaSafety, databaseBudgets } from './limits';
export async function inTransaction<T>(db: DataSource, work: (manager: EntityManager) => Promise<T>): Promise<T> {
  return db.transaction(work);
}
@Injectable()
export class DatabaseReadiness {
  constructor(@Optional() private readonly db?: MysqlDatabase) {}
  async check(): Promise<boolean> {
    const databaseReady = this.db ? await this.db.check() : false;
    // The auth contract and remaining business contracts are not released yet.
    return databaseReady && integrationStatus.runtimeBusinessRoutesEnabled;
  }
}
