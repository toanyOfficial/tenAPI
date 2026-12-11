export interface MysqlSettings {
  enabled: true;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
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
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw new Error('Invalid DB_PORT');
  return {
    enabled: true,
    host: required('DB_HOST'),
    port: Number(port),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
  };
}
