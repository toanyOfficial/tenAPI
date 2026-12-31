import { financeHandler } from './finance/index.js';
import { startRelay } from './orders/outbox.js';
import { ordersHandler } from './orders/index.js';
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
  let orders;
  if (process.env.INTERNAL_ORDERS_ENABLED === 'true') {
    const user = required('ORDERS_DB_USER');
    if ([options.user, process.env.INTERNAL_WRITE_DB_USER, process.env.INTERNAL_PUSH_DB_USER].includes(user))
      throw Error('Separate order account required');
    orders = mysql.createPool({
      ...options,
      user,
      password: required('ORDERS_DB_PASSWORD'),
      connectionLimit: positive('ORDERS_POOL_LIMIT', 10),
      timezone: 'Z',
      supportBigNumbers: true
    });
  }
  let finance;
  if (process.env.INTERNAL_FINANCE_ENABLED === 'true') {
    const user = required('FINANCE_DB_USER');
    if (
      [
        options.user,
        process.env.INTERNAL_WRITE_DB_USER,
        process.env.INTERNAL_PUSH_DB_USER,
        process.env.INTERNAL_ORDERS_DB_USER
      ].includes(user)
    )
      throw Error('Separate finance account required');
    finance = mysql.createPool({
      ...options,
      user,
      password: required('FINANCE_DB_PASSWORD'),
      connectionLimit: positive('FINANCE_POOL_LIMIT', 6),
      timezone: 'Z',
      dateStrings: true,
      supportBigNumbers: true
    });
  }
  const server = createInternal(
    clients,
    lookupOperation(pool),
    reader(pool),
    resourcesHandler(pool, writer),
    push && pushHandler(push),
    orders && ordersHandler(orders, Boolean(finance)),
    finance && financeHandler(finance)
  );
  const relay = process.env.INTERNAL_ORDER_EVENTS_ENABLED === 'true';
  const tenant = clients.find(
    (c) => c.scopes.includes('W078:write') || c.scopes.includes('W080:write')
  )?.tenant;
  if (relay && (!orders || !push || !tenant)) throw Error('Missing relay settings');
  let stop;
  const end = async () => {
    await stop?.();
    await Promise.all([pool.end(), writer?.end(), push?.end(), orders?.end(), finance?.end()]);
  };
  server.once('error', () => {
    console.error('Internal listener unavailable');
    process.exitCode = 1;
    void end();
  });
  server.listen(port, '127.0.0.1', () => {
    if (relay) stop = startRelay(orders, push, tenant);
    console.log('Internal listener ready');
  });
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
