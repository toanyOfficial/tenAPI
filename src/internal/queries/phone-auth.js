import { sql, eq } from 'drizzle-orm';
import { dandorakClient, dandorakOrderHeader } from './schema.js';
import { db } from './context.js';

async function findCustomerByPhone(phone) {
  const normalized = phone.replace(/\D/g, '');
  if (!normalized) {
    return null;
  }
  const [result] = await db
    .select({ phone: dandorakClient.phone })
    .from(dandorakClient)
    .where(sql`replace(${dandorakClient.phone}, '-', '') = ${normalized}`)
    .limit(1);
  return result?.phone ? { phone: result.phone } : null;
}
async function findManagerClientsByPhone(phone) {
  const normalized = phone.replace(/\D/g, '');
  if (!normalized) {
    return [];
  }
  const rows = await db
    .select({
      id: dandorakClient.id,
      title: dandorakClient.title,
      managerPhone: dandorakClient.managerPhone
    })
    .from(dandorakClient)
    .where(eq(dandorakClient.managerPhone, normalized));
  return rows.filter((row) => Boolean(row.id && row.title && row.managerPhone));
}
async function hasOrderHistoryByPhone(phone) {
  const normalized = phone.replace(/\D/g, '');
  if (!normalized) {
    return false;
  }
  const [result] = await db
    .select({ phone: dandorakOrderHeader.phone })
    .from(dandorakOrderHeader)
    .where(sql`replace(${dandorakOrderHeader.phone}, '-', '') = ${normalized}`)
    .limit(1);
  return Boolean(result?.phone);
}

export { findCustomerByPhone, findManagerClientsByPhone, hasOrderHistoryByPhone };
