export const schemaSafety = Object.freeze({ synchronize: false, migrationsRun: false, dropSchema: false });
export const databaseBudgets = Object.freeze({ poolSize: 10, connectTimeoutMs: 3000,
  acquireTimeoutMs: 0, queryTimeoutMs: 2000, readinessTimeoutMs: 2500,
  selectTimeoutMs: 1800, lockWaitTimeoutSeconds: 2 });
