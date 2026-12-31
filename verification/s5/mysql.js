import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { request } from '../s2/client.js';
import { financeRoutes } from '../../src/internal/finance/routes.js';
export function financeAccounts(token) {
  const all = {
    service: 'financeAll',
    tenant: 'tenant',
    token: token(),
    signingKey: token(),
    scopes: ['W104:write', 'operation:read', 'transfer:all']
  };
  return [
    all,
    ...financeRoutes.map((r) => ({
      service: 'finance' + r.id,
      tenant: 'tenant',
      token: token(),
      signingKey: token(),
      scopes: r.write ? [r.scope, 'operation:read'] : [r.scope]
    }))
  ];
}
export async function seedFinance(db) {
  for (const sql of readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').split(/;\s*\n/))
    if (sql.trim()) await db.query(sql);
}
export async function exerciseFinance(url, accounts, db, report, check, orders) {
  report.phase = 'finance';
  const seen = new Set();
  const sql = async (s, args) => (await db.query(s, args))[0];
  async function call(
    n,
    x = {},
    id = 1,
    status = 200,
    key,
    subject,
    account = accounts.find((a) => a.service === 'financeW' + String(n).padStart(3, '0'))
  ) {
    report.phase = 'finance:W' + n;
    const r = request(account, n, x, id, key, subject);
    const res = await fetch(url + r.url, r.init),
      json = await res.json();
    assert.equal(res.status, status, 'W' + n + ' ' + (json.error?.code ?? 'unexpected status'));
    if (status === 200) seen.add(n);
    return json.data;
  }
  const from = '2026-11-01',
    range = { from, to: from },
    ledgerKey = '01000000000';
  await sql(
    "INSERT INTO dandorak_order_header(id,phone,order_date,cancel_yn,office_payment_yn) VALUES(8001,?,'2026-11-01 03:00:00',0,0)",
    [ledgerKey]
  );
  for (let i = 1; i <= 5; i++)
    await sql('INSERT INTO dandorak_quote_header(id,order_header_id,final_amount) VALUES (?,8001,?)', [
      8100 + i,
      i * 10000
    ]);
  await sql(
    "INSERT INTO settle_remained(id,source_table,source_id,amount) VALUES(8401,'quote',8105,5000),(8402,'quote',8105,3000)"
  );
  const entry = {
    ledgerKey,
    orderId: '8001',
    previousBalance: '0',
    orderAmount: '5000',
    paymentAmount: '0',
    adjustmentAmount: '0',
    paymentDate: from
  };
  const l = await call(91, entry);
  assert.equal(l.currentBalance, '-5000');
  await call(91, entry, 1, 409);
  const later = await call(91, { ...entry, orderId: null, previousBalance: '-5000' });
  await call(92, { ...entry, paymentAmount: '5000' }, l.id);
  const [after] = await sql('SELECT previous_balance,current_balance FROM dandorak_ledger WHERE id=?', [
    later.id
  ]);
  assert.equal(Number(after.previous_balance), 0);
  assert.equal(Number(after.current_balance), -5000);
  await call(89, { ledgerKey });
  await call(90, { date: from });
  const recipient = {
    name: 'fixture',
    bankCode: 'A',
    accountNumber: '000000',
    accountHolder: 'fixture',
    aliases: ['alias']
  };
  assert.equal((await call(116))[0].code, 'A');
  const { id } = await call(110, recipient);
  await call(111, { ...recipient, aliases: ['other'] }, id);
  await call(111, { ...recipient, name: 'rollback', aliases: ['reject'] }, id, 422);
  assert.equal((await call(115, {}, id)).name, 'fixture');
  await call(109, { keyword: 'other' });
  assert.deepEqual((await call(115, {}, id)).aliases, ['other']);
  await sql("INSERT INTO tenapi_recipient_access VALUES('tenant','owner',?)", [id]);
  assert.equal((await call(113, { keyword: 'other' })).length, 1);
  assert.equal((await call(114, {}, id)).accountNumber, undefined);
  await call(114, {}, id, 404, undefined, 'other');
  const deposit = { recipientId: id, amount: 12345 };
  await call(108, deposit, 1, 404, undefined, 'other');
  const d = await call(108, deposit);
  await call(105, { status: 'PENDING' });
  await call(104, { allPending: true }, 1, 403);
  const key = randomUUID(),
    file = await call(104, { ids: [d.id] }, 1, 200, key);
  assert.equal(file.total, 12345);
  assert.equal(createHash('sha256').update(Buffer.from(file.base64, 'base64')).digest('hex'), file.sha256);
  assert.deepEqual(await call(104, { ids: [d.id] }, 1, 200, key), file);
  assert.equal((await call(106, {}, d.id)).status, 'EXCEL_CREATED');
  await call(107, { status: 'COMPLETED', expectedStatus: 'PENDING' }, d.id, 409);
  await call(107, { status: 'COMPLETED', expectedStatus: 'EXCEL_CREATED' }, d.id);
  await call(112, {}, id, 409);
  const second = await call(108, deposit);
  const all = accounts[0];
  await call(104, { ids: [] }, 1, 400);
  const race = await Promise.all(
    [all, all].map(async (account) => {
      const r = request(account, 104, { allPending: true });
      const res = await fetch(url + r.url, r.init);
      const body = await res.json();
      if (res.status === 200) assert.ok(body.data.ids.includes(second.id));
      else assert.equal(body.error.code, 'NO_PENDING');
      return res.status;
    })
  );
  assert.deepEqual(race.sort(), [200, 400]);
  assert.equal(Number((await sql('SELECT COUNT(*) n FROM tenapi_transfer_exports'))[0].n), 2);
  await call(112, {}, (await call(110, { ...recipient, name: 'unused', aliases: [] })).id);
  const batch = {
    fileHash: 'a'.repeat(64),
    rows: [1, 2, 3, 4, 0.5].map((i) => ({
      kind: 'card',
      externalId: 'fixture' + i,
      cancelYn: false,
      data: { transaction_date: from, approval_no: 'a' + i, approval_amount: i * 10000 }
    }))
  };
  batch.rows.push({
    kind: 'tax',
    externalId: 'tax1',
    cancelYn: false,
    data: { approval_no: 'test', write_date: from, total_amount: 90000 }
  });
  const preview = await call(102, batch);
  await call(103, { ...batch, fileHash: 'b'.repeat(64), previewKey: preview.previewKey }, 1, 409);
  assert.equal((await call(103, { ...batch, previewKey: preview.previewKey })).count, 6);
  assert.equal((await call(102, batch)).skipped, 6);
  await call(93, range);
  await call(94, { kind: 'manual', ...range });
  await call(94, { kind: 'remain', ...range });
  const pair = (i) => ({
    left: [{ sourceType: 'quote', sourceId: 8100 + i }],
    right: [{ sourceType: 'card', sourceId: i }]
  });
  const manual = async (n, p, extra = {}, id) => {
    const pre = await call(100, { step: n === 95 ? 'remain' : 'manual', ...p });
    assert.ok(pre.canApply, JSON.stringify(pre.validationErrors));
    return call(n, { ...p, ...extra, previewKey: pre.previewKey }, id);
  };
  const stale = await call(100, { step: 'manual', ...pair(1) });
  await sql('UPDATE card_approval_details SET approval_amount=999 WHERE id=1');
  await call(97, { ...pair(1), previewKey: stale.previewKey }, 1, 409);
  assert.equal((await sql('SELECT id FROM dandorak_payment_order_map')).length, 0);
  await sql('UPDATE card_approval_details SET approval_amount=10000 WHERE id=1');
  await manual(97, pair(1));
  await call(
    128,
    {},
    8101,
    409,
    undefined,
    'owner',
    orders.find((a) => a.service === 'ordersW128')
  );
  assert.equal(
    (await sql('SELECT status FROM dandorak_quote_header WHERE id=8101'))[0].status,
    'complete_manual'
  );
  const draft = await manual(98, pair(2), { masterSourceKey: 'quote:8102' });
  await call(94, { kind: 'group', sourceType: 'quote', sourceId: 8102 });
  await manual(99, { ...pair(2), groupId: draft.groupId }, { masterSourceKey: 'quote:8102' });
  await manual(
    95,
    { left: [{ sourceType: 'remain', sourceId: 8401 }], right: [{ sourceType: 'card', sourceId: 5 }] },
    { mode: 'complete', memo: 'fixture' },
    8401
  );
  await call(96, { memo: 'fixture' }, 8402);
  const selected = { step: 2, selectedQuotes: pair(3).left, selectedPayments: pair(3).right };
  const { selectionPreview } = await call(100, { ...selected, ...range });
  await call(101, { ...selected, previewKey: selectionPreview.previewKey });
  const { candidates } = await call(100, { step: 1, ...range });
  const candidate = candidates[0];
  assert.ok(candidate);
  await call(101, {
    step: 1,
    ...range,
    candidateIds: [candidate.candidateId],
    previewKeys: { [candidate.candidateId]: candidate.previewKey }
  });
  await sql(
    "INSERT INTO order_payment_request(order_id,payment_method,receipt_type,tax_completed_yn) VALUES (8001,'CASH','TAX_INVOICE',0),(8001,'CASH','TAX_INVOICE',1)"
  );
  const taxes = await call(129, { orderIds: [8001, 8001] });
  assert.equal(taxes.length, 1);
  assert.equal(taxes[0].quoteAmount, 150000);
  await sql('UPDATE dandorak_order_header SET cancel_yn=1 WHERE id=8001');
  assert.deepEqual(await call(129, { orderIds: [8001] }), []);
  await sql('UPDATE dandorak_order_header SET cancel_yn=0 WHERE id=8001');
  assert.equal(seen.size, financeRoutes.length);
  report.s5 = { routes: seen.size };
  await check();
}
