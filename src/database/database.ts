import { Injectable, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { MysqlDatabase } from './mysql';
import { ApiAuthentication } from '../auth/auth';
export { schemaSafety, databaseBudgets } from './limits';
export async function inTransaction<T>(
  db: DataSource,
  work: (manager: EntityManager) => Promise<T>
): Promise<T> {
  return db.transaction(work);
}
@Injectable()
export class DatabaseReadiness {
  constructor(
    @Optional() private readonly db?: MysqlDatabase,
    @Optional() private readonly auth?: ApiAuthentication
  ) {}
  async check(): Promise<boolean> {
    const databaseReady = this.db ? await this.db.check() : false;
    // Public readiness requires both schema readiness and configured server authentication.
    return databaseReady && Boolean(this.auth?.isConfigured());
  }
}
