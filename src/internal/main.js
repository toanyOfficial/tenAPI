import { pushHandler } from './push/index.js';
import { resourcesHandler } from './resources/index.js';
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
  const options = {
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
  };
  const pool = mysql.createPool(options);
  let writer;
  if (process.env.INTERNAL_WRITE_ENABLED === 'true') {
    const user = required('WRITE_DB_USER');
    if (user === options.user) throw Error('Separate account required');
    writer = mysql.createPool({
      ...options,
      user,
      password: required('WRITE_DB_PASSWORD'),
      connectionLimit: positive('WRITE_POOL_LIMIT', 20)
    });
  }
  let push;
  if (process.env.INTERNAL_PUSH_ENABLED === 'true') {
    const user = required('PUSH_DB_USER');
    if ([options.user, process.env.INTERNAL_WRITE_DB_USER].includes(user))
      throw Error('Separate push account required');
    push = mysql.createPool({
      ...options,
      user,
      password: required('PUSH_DB_PASSWORD'),
      connectionLimit: positive('PUSH_POOL_LIMIT', 10),
      dateStrings: true,
      supportBigNumbers: true,
      timezone: '+09:00'
    });
  }
  const server = createInternal(
    clients,
    lookupOperation(pool),
    reader(pool),
    resourcesHandler(pool, writer),
    push && pushHandler(push)
  );
  const end = () => Promise.all([pool.end(), writer?.end(), push?.end()]);
  server.once('error', () => {
    console.error('Internal listener unavailable');
    process.exitCode = 1;
    void end();
  });
  server.listen(port, '127.0.0.1', () => console.log('Internal listener ready'));
  const close = () => server.close(end);
  process.once('SIGTERM', close);
  process.once('SIGINT', close);
}
try {
  start();
} catch {
  console.error('Invalid internal startup configuration');
  process.exitCode = 1;
}
