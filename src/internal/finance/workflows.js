import { createHash } from 'node:crypto';
import { requireValue as check } from '../input.js';
import { expect } from '../resources/input.js';
import { exact, list, day, hash, text } from './input.js';
import * as m from './payment-management-core-service.js';
import * as u from './payment-management-upload-service.js';

export const digest = (v) => createHash('sha256').update(v).digest('hex');
const stable = (v) =>
  Array.isArray(v)
    ? v.map(stable)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, stable(v[k])])
        )
      : v;
const fingerprint = (v) => digest(JSON.stringify(stable(v)));
export async function mapping(tx, n, x, id, a) {
  if (n === 94) {
    if (x.kind === 'manual') return m.fetchManualMappingSources(x);
    if (x.kind === 'remain') return m.fetchRemainMappingSources(x);
    return m.loadManualMappingWorkingGroup({ ...x, sourceTable: x.sourceType, executor: tx });
  }
  if (n === 96) return m.forceCompleteRemain({ ...x, remainId: id });
  if (n === 101) return x.step === 1 ? m.applyAutoMappingStep1(x) : m.applyAutoMappingStep2(x);
  if (x.step === 1) return m.previewAutoMappingStep1(x);
  if (x.step === 2) return m.previewAutoMappingStep2(x);
  const remain = n === 95 || x.step === 'remain';
  const group = x.groupId
    ? (await m.fetchGroupMapRowsDetailed(tx, x.groupId)).sort((a, b) => a.id - b.id)
    : [];
  expect(!x.groupId || group.length, 'STALE_GROUP', 409);
  const p = await (remain ? m.previewRemainPaymentMapping : m.previewManualPaymentMapping)(x, tx);
  const rows = p.sources.map((s) => ({ ...s, sourceKey: s.sourceType + ':' + s.sourceId }));
  for (const s of rows)
    check(x[s.side].some((r) => r.sourceType === s.sourceType && r.sourceId === s.sourceId));
  const previewKey = fingerprint({ remain, group, rows, groupId: x.groupId ?? null });
  if (n === 100) return { ...p, previewKey };
  expect(x.previewKey === previewKey, 'STALE_PREVIEW', 409);
  expect(p.canApply, 'NOT_APPLICABLE', 409);
  if (remain) {
    check(rows.some((r) => r.sourceKey === 'remain:' + id));
    if (x.mode === 'complete' && p.totals.diff !== 0)
      expect(a.scopes.includes('balance:force'), 'FORBIDDEN', 403);
    const result = await m.applyRemainPaymentMapping({ ...x, masterRemainId: id, previewKey: p.previewKey });
    return { groupId: result.appliedGroupId };
  }
  if (n === 97) {
    const result = await m.applyManualPaymentMapping({
      ...x,
      expectedPreview: {
        quoteTotal: p.totals.quote,
        paymentTotal: p.totals.payment,
        diff: p.totals.diff,
        expectedStatus: p.status
      }
    });
    return { groupId: result.appliedGroupId, status: p.status };
  }
  const master = rows.find((r) => r.sourceKey === x.masterSourceKey);
  check(master);
  const result = await (n === 98 ? m.applyManualMappingTemporary : m.completeManualMapping)({
    ...x,
    groupId: x.groupId ?? null,
    masterSide: master.side,
    rows: rows.map((r) => ({ ...r, role: r === master ? 'master' : 'sub' }))
  });
  return {
    groupId: result.groupId,
    dissolved: !!result.dissolved,
    createdRemain: result.createdRemain ?? null
  };
}
const card =
  'transaction_type transaction_date transaction_time card_company card_number approval_no approval_amount';
export async function upload(c, tx, n, x) {
  check(hash(x.fileHash) && list(x.rows, 500));
  if (n === 103) check(hash(x.previewKey));
  const unique = { card: new Map(), tax: new Map() };
  for (const r of x.rows) {
    exact(r, 'kind externalId cancelYn data');
    check(
      ['card', 'tax'].includes(r.kind) &&
        typeof r.cancelYn === 'boolean' &&
        text(r.externalId, 100) &&
        /^[A-Za-z0-9_.:-]+$/.test(r.externalId)
    );
    const d = r.data;
    exact(
      d,
      r.kind === 'card'
        ? card
        : u.TAX_INSERT_COLUMNS.filter((k) => !['external_id', 'cancel_yn', 'status'].includes(k)).join(' ')
    );
    check(Object.values(d).every((v) => v === null || text(v, 500) || Number.isSafeInteger(v)));
    check(text(d.approval_no, 100) && d.approval_no.trim());
    if (r.kind === 'card') {
      check(day(d.transaction_date) && Number.isSafeInteger(d.approval_amount));
      if (d.card_number != null)
        check(
          text(d.card_number, 30) &&
            /^[\d*-]*\*{4}[\d*-]*$/.test(d.card_number) &&
            d.card_number.replace(/\D/g, '').length <= 10
        );
      for (const k of card.split(' ')) d[k] ??= null;
    } else check(day(d.write_date) && Number.isSafeInteger(d.total_amount));
    const key = r.externalId.toLowerCase(),
      prev = unique[r.kind].get(key);
    check(!prev || fingerprint(prev) === fingerprint(r));
    unique[r.kind].set(key, r);
  }
  for (const [kind, table] of [
    ['card', 'card_approval_details'],
    ['tax', 'tax_invoice_sales']
  ]) {
    const batch = unique[kind];
    if (!batch.size) continue;
    const [found] = await c.query('SELECT external_id FROM ' + table + ' WHERE external_id IN (?)', [
      [...batch.values()].map((r) => r.externalId)
    ]);
    for (const row of found) batch.delete(row.external_id.toLowerCase());
  }
  const cards = [...unique.card.values()],
    tax = [...unique.tax.values()];
  const previewKey = fingerprint([x.fileHash, x.rows, cards, tax]);
  const count = cards.length + tax.length;
  const summary = { count, skipped: x.rows.length - count, previewKey };
  if (n === 102) return summary;
  expect(x.previewKey === previewKey, 'STALE_PREVIEW', 409);
  const before = await u.countPaymentMapRows(tx);
  const inserted = (await u.insertCardRows(tx, cards)) + (await u.insertTaxRows(tx, tax));
  expect(count === inserted && before === (await u.countPaymentMapRows(tx)), 'IMPORT_CONFLICT', 409);
  return summary;
}
