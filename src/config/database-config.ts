import { readFileSync } from 'node:fs';
export interface MysqlSettings {
  enabled: true; host: string; port: number; user: string; password: string; database: string;
  ssl?: { rejectUnauthorized: true; ca?: string };
  serverPublicKey?: string;
}
export function databaseSettings(env: NodeJS.ProcessEnv = process.env): MysqlSettings | undefined {
  if (env.DB_ENABLED === undefined || env.DB_ENABLED === 'false') return undefined;
  if (env.DB_ENABLED !== 'true') throw new Error('DB_ENABLED must be true or false');
  const required = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`${name} is required`);
    return value;
  };
  const port = env.DB_PORT ?? '3306';
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Invalid DB_PORT');
  const tls = env.DB_TLS_MODE ?? 'verify';
  if (tls !== 'verify' && tls !== 'disabled') throw new Error('Invalid DB_TLS_MODE');
  if (tls === 'disabled' && env.NODE_ENV === 'production') throw new Error('Production DB requires verified TLS');
  return { enabled: true, host: required('DB_HOST'), port: Number(port), user: required('DB_USER'),
    password: required('DB_PASSWORD'), database: required('DB_NAME'),
    ...(env.DB_SERVER_PUBLIC_KEY_FILE ? { serverPublicKey: readFileSync(env.DB_SERVER_PUBLIC_KEY_FILE, 'utf8') } : {}),
    ...(tls === 'verify' ? { ssl: { rejectUnauthorized: true as const,
      ...(env.DB_TLS_CA_FILE ? { ca: readFileSync(env.DB_TLS_CA_FILE, 'utf8') } : {}) } } : {}) };
}
