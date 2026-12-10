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
  const host = env.HOST ?? env.HOSTNAME ?? '0.0.0.0';
  if (!host || /[\s/]/.test(host)) throw new Error('HOST must be a hostname or IP address');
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
  dotenv({ override: false, quiet: true });
  return loadConfig();
}
