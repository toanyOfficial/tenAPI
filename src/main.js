import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { createApi } from './api.js';

function required(key) {
  const value = process.env[key];
  if (!value?.trim()) throw new Error('Missing ' + key);
  return value;
}

function port(key, fallback) {
  const value = Number(process.env[key] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error('Invalid ' + key);
  return value;
}

const pool = mysql.createPool({
  serverPublicKey: process.env.DB_PUBLIC_KEY_FILE ? readFileSync(process.env.DB_PUBLIC_KEY_FILE) : undefined,
  socketPath: process.env.DB_SOCKET || undefined,
  host: required('DB_HOST'), port: port('DB_PORT', 3306),
  user: required('DB_USER'), password: required('DB_PASSWORD'), database: required('DB_NAME'),
  charset: 'utf8mb4', connectionLimit: 10, queueLimit: 100, connectTimeout: 5000
});
const server = createApi(pool, { menuToken: required('MENU_TOKEN'), healthToken: required('HEALTH_TOKEN') });
server.listen(port('PORT', 3000), '127.0.0.1', () => {
  console.log('tenAPI listening on 127.0.0.1:' + server.address().port);
});
function stop() {
  server.close(() => pool.end());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
