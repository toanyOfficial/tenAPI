import { AsyncLocalStorage } from 'node:async_hooks';
import { withinCommand } from '../queries/context.js';

const current = new AsyncLocalStorage();
export function bind(connection, work) {
  return withinCommand(connection, (tx) => current.run(tx, work, tx));
}
// The receipt owns BEGIN/COMMIT. Domain operations only join the active transaction.
export const db = {
  transaction: (work) => work(current.getStore()),
  execute: (...args) => current.getStore().execute(...args),
  select: (...args) => current.getStore().select(...args),
  update: (...args) => current.getStore().update(...args)
};
