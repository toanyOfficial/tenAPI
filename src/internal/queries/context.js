import { AsyncLocalStorage } from 'node:async_hooks';
import { drizzle } from 'drizzle-orm/mysql2';

const connections = new AsyncLocalStorage();
// Every query in a composite response uses the same snapshot and connection.
export const db = {
  select: (...args) => connections.getStore().select(...args),
  execute: (...args) => connections.getStore().execute(...args)
};

export async function snapshot(pool, read) {
  const connection = await pool.getConnection();
  let reusable = false;
  try {
    await connection.query('SET SESSION max_execution_time=5000');
    await connection.query("SET SESSION time_zone='+00:00'");
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await connection.query('START TRANSACTION READ ONLY');
    const result = await connections.run(drizzle(connection), read, connection);
    await connection.commit();
    reusable = true;
    return result;
  } finally {
    if (reusable) connection.release();
    else connection.destroy();
  }
}

// S4 has already opened a transaction on this connection, including its receipt.
export function withinCommand(connection, work) {
  const tx = drizzle(connection);
  return connections.run(tx, work, tx);
}
