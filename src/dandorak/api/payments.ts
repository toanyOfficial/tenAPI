import { viewSchema } from './views';
import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Patch,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createCipheriv, randomBytes } from 'node:crypto';
import { RequestWithId } from '../../common/http';
import { JsonValue } from '../domain/idempotency';
import { Contract } from './contract';
import { BusinessCommands } from './commands';
import { BusinessRepository, project } from './repository';
import {
  actor,
  admin,
  date,
  dateTime,
  id,
  match,
  owner,
  pageFields,
  parse,
  sqlTime,
  version,
  z,
} from './validation';
import { mutationSchema, pageSchema, paymentFields, paymentView } from './views';
const method = z.enum(['CARD_ONLINE', 'CARD_ONSITE', 'CASH', 'BANK_TRANSFER', 'MIXED', 'OTHER']);
const receipt = z.enum(['NONE', 'CASH_RECEIPT', 'TAX_INVOICE']);
export const paymentCreate = z
  .object({
    orderId: id,
    paymentMethod: method,
    receiptType: receipt.default('NONE'),
    requestedAt: dateTime.nullable().optional(),
    cardNumber: z
      .string()
      .regex(/^\d{12,19}$/)
      .optional(),
    cardExpiryMonth: z.number().int().min(1).max(12).optional(),
    cardExpiryYear: z.number().int().min(2000).max(9999).optional(),
    cashReceiptPurpose: z.enum(['INCOME_DEDUCTION', 'EXPENSE_PROOF']).optional(),
    receiptIdentifierType: z.enum(['PHONE', 'RESIDENT_NO', 'BUSINESS_NO', 'OTHER']).optional(),
    receiptIdentifier: z.string().max(100).optional(),
    taxInvoiceBusinessNumber: z.string().max(50).optional(),
    taxInvoiceCompanyName: z.string().max(255).optional(),
    taxInvoiceCeoName: z.string().max(100).optional(),
    taxInvoiceAddress: z.string().max(500).optional(),
    taxInvoiceBusinessType: z.string().max(100).optional(),
    taxInvoiceBusinessItem: z.string().max(100).optional(),
    taxInvoiceEmail: z.email().max(255).optional(),
    paymentMemo: z.string().max(16000).optional(),
  })
  .strict();
const receiptFields = [
  'card_expiry_month',
  'card_expiry_year',
  'cash_receipt_purpose',
  'receipt_identifier_type',
  'tax_invoice_business_number',
  'tax_invoice_company_name',
  'tax_invoice_ceo_name',
  'tax_invoice_address',
  'tax_invoice_business_type',
  'tax_invoice_business_item',
  'tax_invoice_email',
  'payment_memo',
] as const;
const paymentDetail = paymentView.extend({
  ...viewSchema('order_payment_request', receiptFields).shape,
  receiptIdentifierMasked: z.string().nullable(),
  hasStoredCard: z.boolean(),
  version: z.string(),
});
const listQuery = z
  .object({
    orderId: id.optional(),
    startDate: date.optional(),
    endDate: date.optional(),
    completed: z.enum(['true', 'false']).optional(),
    ...pageFields,
  })
  .strict();
const resultSchema = mutationSchema(
  z
    .object({ id: z.string(), version: z.string().optional(), deleted: z.boolean().optional() })
    .strict()
);
export function paymentStorage(
  b: z.infer<typeof paymentCreate>,
  stored?: import('./repository').Row
): Record<string, string | number | null> {
  if (['CARD_ONLINE', 'CARD_ONSITE'].includes(b.paymentMethod) && b.receiptType !== 'NONE')
    throw new UnprocessableEntityException();
  if (
    b.receiptType === 'CASH_RECEIPT' &&
    (!b.cashReceiptPurpose || !b.receiptIdentifierType || !b.receiptIdentifier)
  )
    throw new UnprocessableEntityException();
  if (
    b.receiptType === 'TAX_INVOICE' &&
    (!b.taxInvoiceBusinessNumber || !b.taxInvoiceCompanyName || !b.taxInvoiceEmail)
  )
    throw new UnprocessableEntityException();
  let encrypted: string | null = null;
  if (b.paymentMethod === 'CARD_ONLINE') {
    if (b.cardNumber) {
      let checksum = 0;
      let double = false;
      for (const ch of [...b.cardNumber].reverse()) {
        let digit = Number(ch);
        if (double) {
          digit *= 2;
          if (digit > 9) digit -= 9;
        }
        checksum += digit;
        double = !double;
      }
      const now = new Date();
      const year = b.cardExpiryYear ?? 0,
        month = b.cardExpiryMonth ?? 0;
      if (
        checksum % 10 !== 0 ||
        !month ||
        year < now.getUTCFullYear() ||
        (year === now.getUTCFullYear() && month < now.getUTCMonth() + 1)
      )
        throw new UnprocessableEntityException();
      const raw = process.env.CARD_ENCRYPTION_KEY_BASE64;
      const key = raw ? Buffer.from(raw, 'base64') : undefined;
      if (!key || key.length !== 32) throw new ServiceUnavailableException();
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from('tenAPI/card/v1/' + b.orderId));
      const value = Buffer.concat([cipher.update(b.cardNumber, 'utf8'), cipher.final()]);
      encrypted = [
        'tenapi-v1',
        iv.toString('base64url'),
        cipher.getAuthTag().toString('base64url'),
        value.toString('base64url'),
      ].join(':');
    } else if (stored?.card_number_encrypted) encrypted = String(stored.card_number_encrypted);
    else throw new UnprocessableEntityException();
  } else if (b.cardNumber) throw new UnprocessableEntityException();
  return {
    order_id: b.orderId,
    payment_method: b.paymentMethod,
    receipt_type: b.receiptType,
    requested_at: b.requestedAt ? sqlTime(b.requestedAt) : null,
    card_number_encrypted: encrypted,
    card_expiry_month: b.cardExpiryMonth ?? (encrypted ? stored?.card_expiry_month : null) ?? null,
    card_expiry_year: b.cardExpiryYear ?? (encrypted ? stored?.card_expiry_year : null) ?? null,
    cash_receipt_purpose: b.cashReceiptPurpose ?? null,
    receipt_identifier_type: b.receiptIdentifierType ?? null,
    receipt_identifier: b.receiptIdentifier ?? null,
    tax_invoice_business_number: b.taxInvoiceBusinessNumber ?? null,
    tax_invoice_company_name: b.taxInvoiceCompanyName ?? null,
    tax_invoice_ceo_name: b.taxInvoiceCeoName ?? null,
    tax_invoice_address: b.taxInvoiceAddress ?? null,
    tax_invoice_business_type: b.taxInvoiceBusinessType ?? null,
    tax_invoice_business_item: b.taxInvoiceBusinessItem ?? null,
    tax_invoice_email: b.taxInvoiceEmail ?? null,
    payment_memo: b.paymentMemo ?? null,
  };
}
@Injectable()
export class PaymentService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async load(
    r: RequestWithId,
    paymentId: string,
    session?: import('../../database/mysql').SqlSession
  ) {
    const row = await this.repo.one(
      'SELECT * FROM order_payment_request WHERE id=?',
      [paymentId],
      session
    );
    owner(r, (await this.repo.header(String(row.order_id), session)).phone);
    return row;
  }
  view(row: import('./repository').Row) {
    return {
      ...project(row, paymentFields),
      ...project(row, receiptFields),
      receiptIdentifierMasked: row.receipt_identifier
        ? '****' + String(row.receipt_identifier).slice(-4)
        : null,
      hasStoredCard: row.card_number_encrypted !== null,
      version: version(row),
    };
  }
  async detail(r: RequestWithId, paymentId: string) {
    return this.view(await this.load(r, paymentId));
  }
  async byOrder(r: RequestWithId, orderId: string) {
    owner(r, (await this.repo.header(orderId)).phone);
    return (
      await this.repo.rows('SELECT * FROM order_payment_request WHERE order_id=? ORDER BY id', [
        orderId,
      ])
    ).map((x) => this.view(x));
  }
  async monthly(r: RequestWithId, orderId: string) {
    const h = await this.repo.header(orderId);
    owner(r, h.phone);
    const rows = await this.repo.rows(
      "SELECT p.*,h.order_date,(SELECT COALESCE(SUM(d.quantity*d.unit_price),0) FROM dandorak_order_detail d WHERE d.header_id=h.id) AS total FROM order_payment_request p JOIN dandorak_order_header h ON h.id=p.order_id WHERE h.cancel_yn=0 AND REGEXP_REPLACE(h.phone,'[^0-9]','')=REGEXP_REPLACE(?,'[^0-9]','') AND DATE_FORMAT(CONVERT_TZ(h.order_date,'+00:00','+09:00'),'%Y-%m')=DATE_FORMAT(CONVERT_TZ(?,'+00:00','+09:00'),'%Y-%m') ORDER BY h.order_date,p.id",
      [h.phone, h.order_date]
    );
    return rows.map((row) => ({
      ...this.view(row),
      orderDate: String(row.order_date).replace(' ', 'T') + 'Z',
      orderTotalAmount: String(row.total),
    }));
  }
  async list(r: RequestWithId, q: z.infer<typeof listQuery>) {
    admin(r);
    const clauses: string[] = [];
    const args: Array<string | number> = [];
    if (q.orderId) {
      clauses.push('p.order_id=?');
      args.push(q.orderId);
    }
    if (q.startDate) {
      clauses.push('h.order_date>=DATE_SUB(?,INTERVAL 9 HOUR)');
      args.push(q.startDate);
    }
    if (q.endDate) {
      clauses.push('h.order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY)');
      args.push(q.endDate);
    }
    if (q.completed) {
      clauses.push('p.completed_yn=?');
      args.push(q.completed === 'true' ? 1 : 0);
    }
    const from =
      ' FROM order_payment_request p JOIN dandorak_order_header h ON h.id=p.order_id' +
      (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '');
    const result = await this.repo.paged(
      'SELECT p.*' + from + ' ORDER BY p.id DESC',
      'SELECT COUNT(*) AS total' + from,
      args,
      q.page,
      q.pageSize
    );
    return { ...result, rows: result.rows.map((row) => this.view(row)) };
  }
  async create(r: RequestWithId, b: z.infer<typeof paymentCreate>) {
    owner(r, (await this.repo.header(b.orderId)).phone);
    // Never persist cardNumber in the idempotency result or operation metadata.
    return this.commands.execute(
      r,
      'DDK-087',
      'orders/' + b.orderId,
      b as JsonValue,
      async () => {
        owner(r, (await this.repo.header(b.orderId)).phone);
      },
      async (tx) => {
        owner(r, (await this.repo.header(b.orderId, tx.sql, true)).phone);
        const paymentId = await this.repo.insert(
          'order_payment_request',
          paymentStorage(b),
          tx.sql
        );
        return { id: paymentId, version: version(await this.load(r, paymentId, tx.sql)) };
      }
    );
  }
  async change(
    r: RequestWithId,
    action: string,
    paymentId: string,
    mode: 'DELETE' | 'PAYMENT' | 'TAX',
    completed?: boolean
  ) {
    admin(r);
    return this.commands.execute(
      r,
      action,
      'payments/' + paymentId,
      { mode, completed: completed ?? false },
      async () => admin(r),
      async (tx): Promise<JsonValue> => {
        const initial = await this.load(r, paymentId, tx.sql);
        await this.repo.header(String(initial.order_id), tx.sql, true);
        const row = await this.load(r, paymentId, tx.sql);
        match(r, row);
        if (mode === 'TAX' && completed && row.receipt_type === 'NONE')
          throw new UnprocessableEntityException();
        if (mode === 'DELETE') {
          await this.repo.rows('DELETE FROM order_payment_request WHERE id=?', [paymentId], tx.sql);
          return { id: paymentId, deleted: true };
        }
        await this.repo.update(
          'order_payment_request',
          'id',
          paymentId,
          { [mode === 'TAX' ? 'tax_completed_yn' : 'completed_yn']: completed ? 1 : 0 },
          tx.sql
        );
        return { id: paymentId, version: version(await this.load(r, paymentId, tx.sql)) };
      }
    );
  }
}
@ApiTags('dandorak-payments')
@Controller('dandorak')
export class PaymentController {
  constructor(private readonly service: PaymentService) {}
  @Get('payment-requests/monthly')
  @Contract('DDK-083', {
    query: z.object({ orderId: id }).strict(),
    response: z.array(
      paymentDetail.extend({ orderDate: z.string(), orderTotalAmount: z.string() })
    ),
  })
  monthly(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.monthly(r, parse(z.object({ orderId: id }).strict(), q).orderId);
  }
  @Get('payment-requests/by-order')
  @Contract('DDK-084', {
    query: z.object({ orderId: id }).strict(),
    response: z.array(paymentDetail),
  })
  byOrder(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.byOrder(r, parse(z.object({ orderId: id }).strict(), q).orderId);
  }
  @Get('payment-requests/detail')
  @Contract('DDK-085', { query: z.object({ detailId: id }).strict(), response: paymentDetail })
  detail(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.detail(r, parse(z.object({ detailId: id }).strict(), q).detailId);
  }
  @Get('payment-requests/list')
  @Contract('DDK-086', { admin: true, query: listQuery, response: pageSchema(paymentDetail) })
  list(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(listQuery, q));
  }
  @Post('payment-requests')
  @Contract('DDK-087', { body: paymentCreate, mutation: true, response: resultSchema })
  create(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.create(r, parse(paymentCreate, b));
  }
  @Delete('payment-requests')
  @Contract('DDK-088', {
    admin: true,
    body: z.object({ id }).strict(),
    mutation: true,
    versioned: true,
    response: resultSchema,
  })
  remove(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.change(r, 'DDK-088', parse(z.object({ id }).strict(), b).id, 'DELETE');
  }
  @Patch('payment-requests/tax-completed')
  @Contract('DDK-089', {
    admin: true,
    body: z.object({ id, completed: z.boolean() }).strict(),
    mutation: true,
    versioned: true,
    response: resultSchema,
  })
  tax(@Req() r: RequestWithId, @Body() b: unknown) {
    const value = parse(z.object({ id, completed: z.boolean() }).strict(), b);
    return this.service.change(r, 'DDK-089', value.id, 'TAX', value.completed);
  }
  @Patch('payment-requests/completed')
  @Contract('DDK-090', {
    admin: true,
    body: z.object({ id, completed: z.boolean() }).strict(),
    mutation: true,
    versioned: true,
    response: resultSchema,
  })
  completed(@Req() r: RequestWithId, @Body() b: unknown) {
    const value = parse(z.object({ id, completed: z.boolean() }).strict(), b);
    return this.service.change(r, 'DDK-090', value.id, 'PAYMENT', value.completed);
  }
}
