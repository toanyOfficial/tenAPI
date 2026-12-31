import { requireValue as check } from '../input.js';
import { expect } from '../resources/input.js';
const ledger =
  'ledgerKey orderId previousBalance orderAmount paymentAmount adjustmentAmount paymentDate memo';
const recipient =
  'name bankCode accountNumber accountHolder depositDisplay withdrawDisplay memo cmsCode phone aliases';
const manual = 'groupId left right previewKey';
const fields = {
  89: 'ledgerKey from to phone channelNickname title',
  90: 'date phone channelNickname ledgerKey orderId',
  91: ledger,
  92: ledger,
  93: 'from to company phone amount approvalNo status limit offset',
  94: 'from to kind selectedRemainId sourceType sourceId',
  95: manual + ' mode memo',
  96: 'memo',
  97: manual,
  98: manual + ' masterSourceKey',
  99: manual + ' masterSourceKey allowSingleRowComplete',
  100: 'step from to groupId left right selectedQuotes selectedPayments',
  101: 'step from to candidateIds previewKeys selectedQuotes selectedPayments previewKey',
  102: 'fileHash rows',
  103: 'fileHash rows previewKey',
  104: 'ids allPending',
  105: 'from to status recipientName limit',
  106: '',
  107: 'expectedStatus status',
  108: 'recipientId amount memoOverride',
  109: 'keyword limit',
  110: recipient,
  111: recipient,
  112: '',
  113: 'keyword limit',
  114: '',
  115: '',
  116: '',
  129: 'orderIds'
};
export const positive = (v) => Number.isSafeInteger(v) && v > 0;
export const text = (v, max = 255) => typeof v === 'string' && v.length <= max;
export const day = (v) =>
  text(v, 10) &&
  /^[1-9]\d{3}-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
export const hash = (v) => text(v, 64) && /^[a-f0-9]{64}$/.test(v);
export const list = (v, max = 100) => Array.isArray(v) && v.length > 0 && v.length <= max;
export function exact(x, keys) {
  check(
    x &&
      typeof x === 'object' &&
      !Array.isArray(x) &&
      Object.keys(x).every((k) => k && keys.split(' ').includes(k))
  );
}
function refs(x, a, b, allowed) {
  const keys = new Set();
  for (const field of [a, b]) {
    const rows = x[field];
    check(Array.isArray(rows) && rows.length <= 100);
    for (const row of rows) {
      exact(row, 'sourceType sourceId');
      const key = row.sourceType + ':' + row.sourceId;
      check(allowed.includes(row.sourceType) && positive(row.sourceId) && !keys.has(key));
      if (a === 'selectedQuotes') check((field === a) === (row.sourceType === 'quote'));
      keys.add(key);
    }
  }
  check(keys.size <= 100);
}
export function validate(n, x, actor) {
  exact(x, fields[n]);
  for (const k of ['date', 'from', 'to', 'paymentDate']) if (k in x) check(day(x[k]));
  if (x.from && x.to) check(x.from <= x.to && Date.parse(x.to) - Date.parse(x.from) <= 366 * 86400000);
  for (const k of ['limit', 'offset', 'sourceId', 'selectedRemainId'])
    if (k in x) {
      check(typeof x[k] === 'number' || (text(x[k], 15) && /^\d+$/.test(x[k])));
      x[k] = Number(x[k]);
      check(positive(x[k]) || (k === 'offset' && x[k] === 0));
      if (k === 'limit') check(x[k] <= 300);
    }
  if (x.groupId != null) check(positive(x.groupId));
  if (n <= 94 || [96, 105, 107, 108, 109, 110, 111, 113].includes(n)) {
    for (const [k, v] of Object.entries(x)) {
      if (k === 'aliases') {
        check(Array.isArray(v) && v.length <= 100 && v.every((a) => text(a, 100)));
        continue;
      }
      check(v === null || Number.isSafeInteger(v) || text(v, 512));
      if (
        [
          'keyword',
          'phone',
          'title',
          'status',
          'recipientName',
          'company',
          'channelNickname',
          'approvalNo',
          'ledgerKey'
        ].includes(k) &&
        v != null
      )
        check(text(v));
    }
  }
  switch (n) {
    case 90:
      if ('orderId' in x) check(text(x.orderId, 19) && /^\d+$/.test(x.orderId));
      break;
    case 94:
      check(['manual', 'remain', 'group'].includes(x.kind));
      if (x.kind === 'group')
        check(positive(x.sourceId) && ['card', 'quote', 'tax', 'remain'].includes(x.sourceType));
      break;
    case 95:
    case 97:
    case 98:
    case 99:
      refs(x, 'left', 'right', ['quote', 'card', 'tax', 'remain']);
      check(hash(x.previewKey));
      if (n === 95) check(['temporary', 'complete'].includes(x.mode) && (x.memo == null || text(x.memo)));
      if (n >= 98) check(text(x.masterSourceKey, 64));
      if (x.allowSingleRowComplete !== undefined) check(typeof x.allowSingleRowComplete === 'boolean');
      break;
    case 96:
      check(text(x.memo) && x.memo.trim());
      break;
    case 100:
    case 101:
      if (n === 100 && ['manual', 'remain'].includes(x.step)) {
        exact(x, 'step groupId left right');
        refs(x, 'left', 'right', ['quote', 'card', 'tax', 'remain']);
      } else if (x.step === 1) {
        exact(x, n === 100 ? 'step from to' : 'step from to candidateIds previewKeys');
        if (n === 101) {
          check(list(x.candidateIds) && new Set(x.candidateIds).size === x.candidateIds.length);
          check(
            x.previewKeys &&
              typeof x.previewKeys === 'object' &&
              !Array.isArray(x.previewKeys) &&
              Object.keys(x.previewKeys).length === x.candidateIds.length
          );
          check(x.candidateIds.every((k) => text(k, 256) && hash(x.previewKeys[k])));
        }
      } else {
        check(x.step === 2);
        exact(
          x,
          n === 100
            ? 'step from to selectedQuotes selectedPayments'
            : 'step selectedQuotes selectedPayments previewKey'
        );
        if (n === 100) {
          x.selectedQuotes ??= [];
          x.selectedPayments ??= [];
        }
        refs(x, 'selectedQuotes', 'selectedPayments', ['quote', 'tax', 'card']);
        if (n === 101) check(hash(x.previewKey) && x.selectedQuotes.length && x.selectedPayments.length);
      }
      break;
    case 104:
      if (x.allPending === true) {
        check(!('ids' in x));
        expect(actor.scopes.includes('transfer:all'), 'FORBIDDEN', 403);
      } else check(!('allPending' in x) && list(x.ids, 1000) && x.ids.every(positive));
      break;
    case 107:
      check([x.expectedStatus, x.status].every((s) => ['PENDING', 'EXCEL_CREATED', 'COMPLETED'].includes(s)));
      break;
    case 108:
      check(positive(x.recipientId) && positive(x.amount) && x.amount <= 2147483647);
      break;
    case 129:
      check(list(x.orderIds, 500) && x.orderIds.every(positive));
      x.orderIds = [...new Set(x.orderIds)];
  }
  return x;
}
