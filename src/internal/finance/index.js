import { randomUUID } from 'node:crypto';
import { command } from '../resources/commands.js';
import { expect, Problem } from '../resources/input.js';
import { requireValue as check } from '../input.js';
import { snapshot } from '../queries/context.js';
import { bind } from '../orders/db.js';
import { validate } from './input.js';
import * as ledger from './ledger-management-query-service.js';
import { fetchPaymentManagementGroups } from './payment-management-query-service.js';
import * as files from './admin-deposit-excel-service.js';
import * as deposits from './admin-deposit-request-service.js';
import * as admin from './admin-recipient-service.js';
import { createDepositRequest } from './deposit-request-service.js';
import { searchRecipients, getRecipientById } from './recipient-queries.js';
import { fetchTaxInvoiceSources } from './tax-invoice-export-queries.js';
import { mapping, upload, digest } from './workflows.js';

const publicFields = ({ id, name, bankName, aliases }) => ({ id, name, bankName, aliases });
const owner = (a) => [a.service, a.tenant, a.subject];
async function run(c, tx, n, x, id, a) {
  if (n === 108 || n === 114) {
    const [[grant]] = await c.execute(
      'SELECT recipient_id FROM tenapi_recipient_access WHERE tenant_id=? AND subject_id=? AND recipient_id=?',
      [a.tenant, a.subject, n === 108 ? x.recipientId : id]
    );
    expect(grant);
  }
  if (n >= 94 && n <= 101) return mapping(tx, n, x, id, a);
  if (n === 102 || n === 103) return upload(c, tx, n, x);
  switch (n) {
    case 89:
      return ledger.fetchLedgerManagementRows(x);
    case 90:
      return ledger.searchLedgerOrders(x);
    case 91:
    case 92: {
      const r = await (n === 91 ? ledger.createLedgerRow(x) : ledger.updateLedgerRow(id, x));
      await c.execute(
        "INSERT INTO tenapi_order_events(event_type,reference_id,attributes) VALUES ('LEDGER_UPDATED',?,JSON_OBJECT())",
        [r.id]
      );
      return r;
    }
    case 93:
      return fetchPaymentManagementGroups(x);
    case 104: {
      const { buffer, ...meta } = await (x.allPending
        ? files.generateHanaTransferExcelForAllPending()
        : files.generateHanaTransferExcelByIds(x.ids));
      const fileRef = randomUUID();
      await c.execute(
        'INSERT INTO tenapi_transfer_exports(file_ref,service_id,tenant_id,subject_id,content) VALUES (?,?,?,?,?)',
        [fileRef, ...owner(a), buffer]
      );
      return { ...meta, fileRef, sha256: digest(buffer) };
    }
    case 105:
      return deposits.listAdminDepositRequests(x);
    case 106:
      return deposits.getAdminDepositRequestById(id);
    case 107: {
      const [[row]] = await c.execute('SELECT status FROM deposit_requests WHERE id=? FOR UPDATE', [id]);
      expect(row);
      expect(row.status === x.expectedStatus, 'STALE_STATUS', 409);
      await deposits.updateAdminDepositRequestStatus(id, x.status);
      return { id, status: x.status };
    }
    case 108:
      return { id: (await createDepositRequest(x)).id };
    case 109:
      return admin.listAdminRecipients(x.keyword ?? '', x.limit);
    case 110:
      return { id: (await admin.createAdminRecipient(x)).id };
    case 111:
      await admin.updateAdminRecipient(id, x);
      return { id };
    case 112: {
      const [[used]] = await c.execute('SELECT id FROM deposit_requests WHERE recipient_id=? LIMIT 1', [id]);
      expect(!used, 'REFERENCE_CONFLICT', 409);
      await c.execute('DELETE FROM tenapi_recipient_access WHERE recipient_id=?', [id]);
      await c.execute('DELETE FROM recipient_aliases WHERE recipient_id=?', [id]);
      expect(await admin.deleteAdminRecipient(id));
      return { id };
    }
    case 113:
      return (await searchRecipients(x.keyword ?? '', x.limit, a)).map(publicFields);
    case 114: {
      const r = await getRecipientById(id);
      expect(r);
      return publicFields(r);
    }
    case 115:
      return admin.getAdminRecipientById(id);
    case 116:
      return (await c.execute('SELECT code,name FROM banks ORDER BY code'))[0];
    case 129:
      return fetchTaxInvoiceSources(x.orderIds);
    default:
      throw new Problem(404, 'NOT_FOUND');
  }
}
export function financeHandler(pool) {
  return async (route, a, path, raw, key) => {
    const id = Number(route.path.exec(path)[1] ?? 0),
      n = Number(route.id.slice(1)),
      x = validate(n, raw, a);
    async function execute(c) {
      try {
        if (route.write) {
          await c.query("SET SESSION time_zone='+00:00'");
          const [[gate]] = await c.execute('SELECT id FROM tenapi_order_gate WHERE id=1 FOR UPDATE');
          expect(gate, 'UNAVAILABLE', 503);
        }
        const data = await bind(c, (tx) => run(c, tx, n, x, id, a));
        expect(data != null);
        return data;
      } catch (e) {
        if (
          [
            'ER_CHECK_CONSTRAINT_VIOLATED',
            'ER_DATA_TOO_LONG',
            'ER_TRUNCATED_WRONG_VALUE',
            'ER_WARN_DATA_OUT_OF_RANGE',
            'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD'
          ].includes((e.cause ?? e).code)
        )
          throw new Problem(422, 'INVALID_FINANCE');
        if (
          ['ER_DUP_ENTRY', 'ER_ROW_IS_REFERENCED_2', 'ER_NO_REFERENCED_ROW_2'].includes((e.cause ?? e).code)
        )
          throw new Problem(409, 'REFERENCE_CONFLICT');
        if (
          /^(LedgerValidation|PaymentManagementCore|PaymentManagementValidation|PaymentUploadApply|AdminDepositExcel|AdminDepositRequestValidation|AdminRecipientValidation|DepositValidation)Error$/.test(
            e.name
          )
        )
          throw new Problem(
            [400, 404, 409, 422].includes(e.status) ? e.status : 422,
            /^[A-Z_]+$/.test(e.code) ? e.code : 'INVALID_FINANCE'
          );
        throw e;
      }
    }
    if (!route.write) return { status: 200, data: await snapshot(pool, execute) };
    check(typeof key === 'string' && /^[a-zA-Z0-9_-]{16,128}$/.test(key));
    const result = await command(pool, a, key, route.id, { id, x }, execute, { serializable: true });
    if (n === 104 && result.status === 200) {
      const [[file]] = await pool.execute(
        'SELECT content FROM tenapi_transfer_exports WHERE file_ref=? AND service_id=? AND tenant_id=? AND subject_id=?',
        [result.data.fileRef, ...owner(a)]
      );
      expect(file && digest(file.content) === result.data.sha256, 'EXPORT_UNAVAILABLE', 503);
      result.data.base64 = file.content.toString('base64');
    }
    return result;
  };
}
