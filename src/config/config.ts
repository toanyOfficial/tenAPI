import { config as dotenv } from 'dotenv';

export interface RuntimeConfig {
  port: number;
  host: string;
  nodeEnv: string;
}
export function loadConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const portText = env.PORT ?? '3900';
  if (!/^\d+$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }
  const host = '127.0.0.1';
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) throw new Error('Invalid NODE_ENV');
  if (env.CARD_ENCRYPTION_KEY_BASE64) {
    const key = Buffer.from(env.CARD_ENCRYPTION_KEY_BASE64, 'base64');
    if (key.length !== 32 || key.toString('base64') !== env.CARD_ENCRYPTION_KEY_BASE64)
      throw new Error('Invalid card encryption key');
  }
  return { port: Number(portText), host, nodeEnv };
}
export function loadEnvironment(): RuntimeConfig {
  const defaults: NodeJS.ProcessEnv = {};
  dotenv({ processEnv: defaults, quiet: true });
  for (const key of ['DB_ENABLED','DB_HOST','DB_PORT','DB_USER','DB_PASSWORD','DB_NAME','CARD_ENCRYPTION_KEY_BASE64','ADMIN_ID','ADMIN_PASSWORD','SESSION_SECRET']) {
    if (process.env[key] === undefined && defaults[key] !== undefined) process.env[key] = defaults[key];
  }
  return loadConfig();
}
