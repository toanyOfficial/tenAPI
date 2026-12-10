import source from './catalog.json';
export const specification = source;
export const integrationStatus = {
  database: 'MYSQL_9_4_SCHEMA_RECEIVED', authentication: 'AWAITING_AUTH_CONTRACT',
  runtimeBusinessRoutesEnabled: false
} as const;
