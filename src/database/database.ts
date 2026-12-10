import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
// Apply these invariants to the engine-specific DataSource once the DB contract is approved.
export const schemaSafety = Object.freeze({ synchronize: false, migrationsRun: false, dropSchema: false });
export const databaseBudgets = Object.freeze({ poolSize: 10, connectTimeoutMs: 3000,
  acquireTimeoutMs: 3000, queryTimeoutMs: 2000, readinessTimeoutMs: 2500 });
// Driver-specific *enforced* pool/acquire/statement timeout options are pending engine selection.
// maxQueryExecutionTime is a slow-query log threshold, NOT an execution timeout.
export async function inTransaction<T>(db: DataSource, work: (manager: EntityManager) => Promise<T>): Promise<T> {
  return db.transaction(work);
}
@Injectable()
export class DatabaseReadiness {
  async check(): Promise<boolean> {
    // No DB credentials, tables, engine or schema manifest is known. Never claim ready.
    return false;
  }
}
