// Adapted from dandorak_web e8514ac, lib/ledger-management-query-service.ts
import { sql } from 'drizzle-orm';
import { db } from '../orders/db.js';

const hasPaymentDateColumn = () => {
  return db
    .execute(
      sql`
    select count(*) as columnCount
    from information_schema.columns
    where table_schema = database()
      and table_name = 'dandorak_ledger'
      and column_name = 'payment_date'
  `
    )
    .then(([rows]) => Number(rows?.[0]?.columnCount ?? 0) > 0);
};
const LedgerValidationError = class extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.name = 'LedgerValidationError';
  }
  status;
};
const integerPattern = /^-?\d+$/;
const normalizeInteger = (value, field) => {
  const text = String(value ?? '')
    .replace(/,/g, '')
    .trim();
  if (!integerPattern.test(text)) throw new LedgerValidationError(`${field}은(는) 정수로 입력해 주세요.`);
  return BigInt(text).toString();
};
const normalizeNonNegativeInteger = (value, field) => {
  const normalized = normalizeInteger(value, field);
  if (BigInt(normalized) < 0n)
    throw new LedgerValidationError(`${field}은(는) 0 이상의 정수로 입력해 주세요.`);
  return normalized;
};
const nullableText = (value) => String(value ?? '').trim() || null;
const normalizeOrderId = (value) => {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (!/^\d+$/.test(text) || BigInt(text) <= 0n)
    throw new LedgerValidationError('관련 주문번호가 올바르지 않습니다.');
  return BigInt(text).toString();
};
const calculateCurrentBalance = (input) =>
  (
    BigInt(input.previousBalance) +
    BigInt(input.paymentAmount) +
    BigInt(input.adjustmentAmount) -
    BigInt(input.orderAmount)
  ).toString();
const normalizeLedgerInput = (input) => {
  const ledgerKey = String(input.ledgerKey ?? '').replace(/\D/g, '');
  if (!/^010\d{8}$/.test(ledgerKey))
    throw new LedgerValidationError('장부 식별값은 010으로 시작하는 11자리 휴대폰번호로 입력해 주세요.');
  const paymentDate = String(input.paymentDate ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate))
    throw new LedgerValidationError('결제·조정일자를 입력해 주세요.');
  return {
    ledgerKey,
    orderId: normalizeOrderId(input.orderId),
    previousBalance: normalizeInteger(input.previousBalance, '기존잔액'),
    orderAmount: normalizeNonNegativeInteger(input.orderAmount, '주문금액'),
    paymentAmount: normalizeNonNegativeInteger(input.paymentAmount, '결제금액'),
    adjustmentAmount: normalizeInteger(input.adjustmentAmount, '조정금액'),
    paymentDate,
    memo: nullableText(input.memo)
  };
};
const mapRow = (row) => ({
  id: String(row.id),
  ledgerKey: String(row.ledgerKey),
  orderId: row.orderId === null ? null : String(row.orderId),
  previousBalance: String(row.previousBalance),
  orderAmount: String(row.orderAmount),
  paymentAmount: String(row.paymentAmount),
  adjustmentAmount: String(row.adjustmentAmount),
  currentBalance: String(row.currentBalance),
  memo: row.memo === null ? null : String(row.memo),
  paymentDate: row.paymentDate === null ? null : String(row.paymentDate),
  createdAt: String(row.createdAt),
  updatedAt: String(row.updatedAt),
  orderTitle: row.orderTitle === null ? null : String(row.orderTitle),
  orderPhone: row.orderPhone === null ? null : String(row.orderPhone),
  channelNickname: row.channelNickname === null ? null : String(row.channelNickname),
  latestChannelNickname: row.latestChannelNickname === null ? null : String(row.latestChannelNickname),
  orderDate: row.orderDate === null ? null : String(row.orderDate)
});
async function fetchLedgerManagementRows(filters = {}) {
  const paymentDateExpression = (await hasPaymentDateColumn())
    ? sql`date_format(ledger.payment_date, '%Y-%m-%d')`
    : sql`null`;
  const conditions = [];
  if (filters.from) conditions.push(sql`date(header.order_date) >= ${filters.from}`);
  if (filters.to) conditions.push(sql`date(header.order_date) <= ${filters.to}`);
  if (filters.phone) conditions.push(sql`header.phone like ${`%${filters.phone.replace(/\D/g, '')}%`}`);
  if (filters.channelNickname)
    conditions.push(sql`header.channel_nickname like ${`%${filters.channelNickname.trim()}%`}`);
  if (filters.title) conditions.push(sql`header.title like ${`%${filters.title.trim()}%`}`);
  if (filters.ledgerKey) conditions.push(sql`ledger.ledger_key = ${filters.ledgerKey.replace(/\D/g, '')}`);
  const where = conditions.length ? sql`where ${sql.join(conditions, sql` and `)}` : sql``;
  const executeQuery = (paymentDateExpression2) =>
    db.execute(sql`
      select ledger.id, ledger.ledger_key as ledgerKey, ledger.order_id as orderId,
        ledger.previous_balance as previousBalance, ledger.order_amount as orderAmount,
        ledger.payment_amount as paymentAmount, ledger.adjustment_amount as adjustmentAmount,
        ledger.current_balance as currentBalance, ledger.memo,
        ${paymentDateExpression2} as paymentDate,
        date_format(ledger.created_at, '%Y-%m-%d %H:%i') as createdAt,
        date_format(ledger.updated_at, '%Y-%m-%d %H:%i') as updatedAt,
        header.title as orderTitle, header.phone as orderPhone, header.channel_nickname as channelNickname,
        (select recent.channel_nickname from dandorak_order_header recent
          where cast(replace(replace(replace(recent.phone, '-', ''), '.', ''), ' ', '') as binary) = cast(ledger.ledger_key as binary)
            and recent.channel_nickname is not null
          order by recent.order_date desc, recent.id desc limit 1) as latestChannelNickname,
        date_format(header.order_date, '%Y-%m-%d %H:%i') as orderDate
      from dandorak_ledger ledger left join dandorak_order_header header on header.id = ledger.order_id
      ${where} order by ledger.created_at desc, ledger.id desc limit 500
    `);
  let rows;
  try {
    [rows] = await executeQuery(sql`date_format(ledger.payment_date, '%Y-%m-%d')`);
  } catch (error) {
    const databaseError = error;
    const missingPaymentDate =
      databaseError.code === 'ER_BAD_FIELD_ERROR' && databaseError.message?.includes('payment_date');
    if (!missingPaymentDate) throw error;
    [rows] = await executeQuery(sql`null`);
  }
  return (rows ?? []).map(mapRow);
}
async function searchLedgerOrders(filters) {
  const conditions = [sql`header.cancel_yn = 0`];
  if (filters.date) conditions.push(sql`date(header.order_date) = ${filters.date}`);
  if (filters.phone) conditions.push(sql`header.phone like ${`%${filters.phone.replace(/\D/g, '')}%`}`);
  if (filters.ledgerKey)
    conditions.push(
      sql`replace(replace(replace(header.phone, '-', ''), '.', ''), ' ', '') = ${filters.ledgerKey.replace(/\D/g, '')}`
    );
  if (filters.orderId) conditions.push(sql`header.id = ${filters.orderId.replace(/\D/g, '')}`);
  if (filters.channelNickname)
    conditions.push(sql`header.channel_nickname like ${`%${filters.channelNickname.trim()}%`}`);
  const [rows] = await db.execute(sql`
    select
      header.id as orderId,
      date_format(header.order_date, '%Y-%m-%d %H:%i') as orderDate,
      header.phone,
      header.title,
      header.channel_nickname as channelNickname,
      coalesce((
        select sum(detail.quantity * coalesce(detail.unit_price, item.price, 0))
        from dandorak_order_detail detail
        left join dandorak_item item on item.id = detail.item_id
        where detail.header_id = header.id
      ), 0) as orderAmount,
      coalesce((
        select sum(quote.final_amount)
        from dandorak_quote_header quote
        where quote.order_header_id = header.id
      ), 0) as paymentAmount,
      coalesce((
        select ledger.current_balance
        from dandorak_ledger ledger
        where cast(ledger.ledger_key as binary) = cast(replace(replace(replace(header.phone, '-', ''), '.', ''), ' ', '') as binary)
        order by ledger.id desc limit 1
      ), 0) as previousBalance,
      exists(select 1 from dandorak_ledger ledger where ledger.order_id = header.id) as hasLedgerEntry
    from dandorak_order_header header
    where ${sql.join(conditions, sql` and `)}
    order by header.order_date desc, header.id desc
    limit 100
  `);
  return (rows ?? []).map((row) => ({
    orderId: String(row.orderId),
    orderDate: row.orderDate === null ? null : String(row.orderDate),
    phone: String(row.phone),
    channelNickname: row.channelNickname === null ? null : String(row.channelNickname),
    title: row.title === null ? null : String(row.title),
    orderAmount: String(row.orderAmount ?? 0),
    paymentAmount: String(row.paymentAmount ?? 0),
    previousBalance: String(row.previousBalance ?? 0),
    hasLedgerEntry: Number(row.hasLedgerEntry ?? 0) === 1
  }));
}
async function assertOrderMatchesLedger(tx, orderId, ledgerKey) {
  if (!orderId) return;
  const [rows] = await tx.execute(sql`select phone from dandorak_order_header where id = ${orderId} limit 1`);
  const phone = rows?.[0]?.phone;
  if (!phone) throw new LedgerValidationError('관련 주문을 찾을 수 없습니다.');
  if (phone.replace(/\D/g, '') !== ledgerKey)
    throw new LedgerValidationError('관련 주문의 연락처와 장부 식별값이 일치하지 않습니다.');
}
async function recalculateFollowingRows(tx, ledgerKey, afterId, balance) {
  const [rows] = await tx.execute(
    sql`select id, order_amount as orderAmount, payment_amount as paymentAmount, adjustment_amount as adjustmentAmount from dandorak_ledger where ledger_key = ${ledgerKey} and id > ${afterId} order by id asc`
  );
  let previous = balance;
  for (const row of rows ?? []) {
    const current = calculateCurrentBalance({
      previousBalance: previous,
      orderAmount: String(row.orderAmount),
      paymentAmount: String(row.paymentAmount),
      adjustmentAmount: String(row.adjustmentAmount)
    });
    await tx.execute(
      sql`update dandorak_ledger set previous_balance = ${previous}, current_balance = ${current} where id = ${String(row.id)}`
    );
    previous = current;
  }
}
async function verifyPreviousBalance(tx, input, id = null) {
  const [rows] = await tx.execute(sql`select current_balance as balance from dandorak_ledger
 where ledger_key=${input.ledgerKey} and (${id} is null or id<${id}) order by id desc limit 1`);
  if (rows.length && BigInt(rows[0].balance) !== BigInt(input.previousBalance))
    throw new LedgerValidationError('Stale balance', 409);
}
async function createLedgerRow(raw) {
  const input = normalizeLedgerInput(raw);
  const current = calculateCurrentBalance(input);
  return db.transaction(async (tx) => {
    await assertOrderMatchesLedger(tx, input.orderId, input.ledgerKey);
    await verifyPreviousBalance(tx, input);
    const [result] = await tx.execute(
      sql`insert into dandorak_ledger (ledger_key, order_id, previous_balance, order_amount, payment_amount, adjustment_amount, current_balance, payment_date, memo) values (${input.ledgerKey}, ${input.orderId}, ${input.previousBalance}, ${input.orderAmount}, ${input.paymentAmount}, ${input.adjustmentAmount}, ${current}, ${input.paymentDate}, ${input.memo})`
    );
    return { id: String(result.insertId), currentBalance: current };
  });
}
async function updateLedgerRow(idValue, raw) {
  const id = normalizeOrderId(idValue);
  if (!id) throw new LedgerValidationError('장부 행 식별값이 올바르지 않습니다.');
  const input = normalizeLedgerInput(raw);
  const current = calculateCurrentBalance(input);
  return db.transaction(async (tx) => {
    const [existing] = await tx.execute(
      sql`select id, ledger_key as ledgerKey from dandorak_ledger where id = ${id} limit 1`
    );
    if (!existing?.[0]) throw new LedgerValidationError('수정할 장부 행을 찾을 수 없습니다.', 404);
    if (String(existing[0].ledgerKey) !== input.ledgerKey)
      throw new LedgerValidationError('기존 장부 식별값은 변경할 수 없습니다.');
    await assertOrderMatchesLedger(tx, input.orderId, input.ledgerKey);
    await verifyPreviousBalance(tx, input, id);
    await tx.execute(
      sql`update dandorak_ledger set order_id = ${input.orderId}, previous_balance = ${input.previousBalance}, order_amount = ${input.orderAmount}, payment_amount = ${input.paymentAmount}, adjustment_amount = ${input.adjustmentAmount}, current_balance = ${current}, payment_date = ${input.paymentDate}, memo = ${input.memo} where id = ${id}`
    );
    await recalculateFollowingRows(tx, input.ledgerKey, id, current);
    return { id, currentBalance: current };
  });
}
export {
  LedgerValidationError,
  calculateCurrentBalance,
  createLedgerRow,
  fetchLedgerManagementRows,
  searchLedgerOrders,
  updateLedgerRow
};
