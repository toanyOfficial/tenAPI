import { reader } from './reads.js';
import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { createInternal, lookupOperation } from './operations.js';

function required(name) {
  const value = process.env['INTERNAL_' + name];
  if (!value?.trim()) throw Error('Missing INTERNAL_' + name);
  return value;
}
function positive(name, maximum) {
  const value = Number(required(name));
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw Error('Invalid ' + name);
  return value;
}

function start() {
  const port = positive('PORT', 65535);
  if (port === 3900) throw Error('Reserved port');
  const clients = JSON.parse(required('CLIENTS'));
  const pool = mysql.createPool({
    serverPublicKey: readFileSync(required('DB_PUBLIC_KEY_FILE')),
    host: '127.0.0.1',
    port: positive('DB_PORT', 65535),
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: required('DB_NAME'),
    connectionLimit: positive('POOL_LIMIT', 100),
    waitForConnections: false,
    connectTimeout: 3000,
    charset: 'utf8mb4'
  });
  const server = createInternal(clients, lookupOperation(pool), reader(pool));
  server.once('error', () => {
    console.error('Internal listener unavailable');
    process.exitCode = 1;
    void pool.end();
  });
  server.listen(port, '127.0.0.1', () => console.log('Internal listener ready'));
  const close = () => server.close(() => pool.end());
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
}
try {
  start();
} catch {
  console.error('Invalid internal startup configuration');
  process.exitCode = 1;
}
