import {
  Body,
  Controller,
  Injectable,
  Post,
  Req,
  StreamableFile,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import ExcelJS from 'exceljs';
import { join } from 'node:path';
import { RequestWithId } from '../../common/http';
import { TAX_INVOICE_SUPPLIER as supplier } from '../domain/tax-supplier';
import { BusinessRepository } from './repository';
import { Contract } from './contract';
import { admin, date, id, money, parse, z } from './validation';
const input = z
  .object({
    orderIds: z.array(id).min(1).max(100),
    amounts: z.record(z.string(), money).default({}),
    dates: z.record(z.string(), date).default({}),
    grouping: z.record(z.string(), z.enum(['combined', 'separate'])).default({}),
    emails: z.record(z.string(), z.string().max(255)).default({}),
  })
  .strict();
const source = z
  .object({
    paymentRequestId: z.string(),
    orderId: z.string(),
    orderDate: z.string(),
    requestedDate: z.string().nullable(),
    monthly: z.boolean(),
    split: z.boolean(),
    quoteAmount: z.string(),
    businessNumber: z.string(),
    companyName: z.string(),
    ceoName: z.string(),
    address: z.string(),
    businessType: z.string(),
    businessItem: z.string(),
    email: z.string(),
  })
  .strict();
type Source = z.infer<typeof source>;
const draft = z
  .object({
    key: z.string(),
    date: z.string(),
    combined: z.boolean(),
    sources: z.array(source),
    total: z.string(),
    supply: z.string(),
    tax: z.string(),
    item: z.string(),
    issues: z.array(z.string()),
  })
  .strict();
const preview = z.object({ drafts: z.array(draft), valid: z.boolean() }).strict();
const emails = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
const bytes = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) <= 127 ? 1 : 2), 0);
@Injectable()
export class TaxExportService {
  constructor(private readonly repo: BusinessRepository) {}
  async prepare(r: RequestWithId, b: z.infer<typeof input>) {
    admin(r);
    if (new Set(b.orderIds).size !== b.orderIds.length) throw new UnprocessableEntityException();
    const sources: Source[] = [];
    for (const key of b.orderIds) {
      const h = await this.repo.header(key);
      if (Number(h.cancel_yn)) throw new UnprocessableEntityException();
      const quote = await this.repo.one(
        'SELECT COALESCE(SUM(final_amount),0) AS total FROM dandorak_quote_header WHERE order_header_id=?',
        [key]
      );
      const rows = await this.repo.rows(
        "SELECT * FROM order_payment_request WHERE order_id=? AND receipt_type='TAX_INVOICE' ORDER BY id",
        [key]
      );
      if (!rows.length) throw new UnprocessableEntityException();
      const clients = await this.repo.rows(
        'SELECT tax_invoice_settle_type FROM dandorak_client WHERE phone=? ORDER BY id',
        [h.phone]
      );
      for (const row of rows) {
        const paymentRequestId = String(row.id);
        sources.push({
          paymentRequestId,
          orderId: key,
          orderDate: new Date(
            Date.parse(String(h.order_date).replace(' ', 'T') + 'Z') + 9 * 3600000
          )
            .toISOString()
            .slice(0, 10),
          requestedDate: row.requested_at ? String(row.requested_at).slice(0, 10) : null,
          monthly: clients[0]?.tax_invoice_settle_type === 2,
          split: rows.length > 1,
          quoteAmount: String(quote.total),
          businessNumber: String(row.tax_invoice_business_number ?? '').replace(/[-\s]/g, ''),
          companyName: String(row.tax_invoice_company_name ?? ''),
          ceoName: String(row.tax_invoice_ceo_name ?? ''),
          address: String(row.tax_invoice_address ?? ''),
          businessType: String(row.tax_invoice_business_type ?? ''),
          businessItem: String(row.tax_invoice_business_item ?? ''),
          email: emails(b.emails[paymentRequestId] ?? String(row.tax_invoice_email ?? '')).join(
            ';'
          ),
        });
      }
    }
    const allOrderTotals = new Map<string, bigint>();
    for (const s of sources)
      allOrderTotals.set(
        s.orderId,
        (allOrderTotals.get(s.orderId) ?? 0n) +
          BigInt(s.split ? (b.amounts[s.paymentRequestId] ?? '0') : s.quoteAmount)
      );
    const groups = new Map<string, Source[]>();
    for (const s of sources) {
      const mode = b.grouping[s.businessNumber];
      const key =
        mode === 'combined'
          ? 'combined:' + s.businessNumber
          : mode === 'separate'
            ? 'payment:' + s.paymentRequestId
            : s.monthly
              ? 'monthly:' + s.businessNumber + ':' + s.orderDate.slice(0, 7)
              : 'payment:' + s.paymentRequestId;
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    const drafts: z.infer<typeof draft>[] = [];
    for (const [key, items] of groups) {
      const first = items[0]!,
        combined =
          b.grouping[first.businessNumber] === 'combined' ||
          (b.grouping[first.businessNumber] !== 'separate' && first.monthly);
      const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10),
        invoiceDate = b.dates[key] ?? (combined ? today : (first.requestedDate ?? first.orderDate)),
        issues = new Set<string>();
      let total = 0n;
      for (const s of items) {
        if (!/^(\d{10}|\d{13})$/.test(s.businessNumber) || s.businessNumber === '9999999999999')
          issues.add('INVALID_BUSINESS_NUMBER');
        for (const [field, max, required] of [
          ['companyName', 70, true],
          ['ceoName', 30, true],
          ['address', 150, false],
          ['businessType', 40, false],
          ['businessItem', 60, false],
        ] as const) {
          if ((required && !s[field]) || bytes(s[field]) > max)
            issues.add('INVALID_' + field.toUpperCase());
        }
        const recipients = emails(s.email);
        if (
          recipients.length > 2 ||
          recipients.some((e) => !z.email().safeParse(e).success || bytes(e) > 40)
        )
          issues.add('INVALID_EMAIL');
        if (
          ['companyName', 'ceoName', 'address', 'businessType', 'businessItem', 'email'].some(
            (field) => s[field as keyof Source] !== first[field as keyof Source]
          )
        )
          issues.add('RECIPIENT_MISMATCH');
        const value = BigInt(s.split ? (b.amounts[s.paymentRequestId] ?? '0') : s.quoteAmount);
        if (value <= 0n || value > BigInt(s.quoteAmount) || BigInt(s.quoteAmount) <= 0n)
          issues.add('INVALID_AMOUNT');
        if ((allOrderTotals.get(s.orderId) ?? 0n) > BigInt(s.quoteAmount))
          issues.add('ORDER_TOTAL_EXCEEDED');
        total += value;
      }
      if (total <= 0n || total > 999999999999999n) issues.add('TOTAL_OUT_OF_RANGE');
      const supply = (total * 10n + 5n) / 11n;
      drafts.push({
        key,
        date: invoiceDate,
        combined,
        sources: items,
        total: total.toString(),
        supply: supply.toString(),
        tax: (total - supply).toString(),
        item: combined
          ? `${items.every((x) => x.orderDate.slice(0, 7) === first.orderDate.slice(0, 7)) ? first.orderDate.slice(0, 7) + ' ' : ''}도시락 (${new Set(items.map((x) => x.orderId)).size}건)`
          : '도시락',
        issues: [...issues],
      });
    }
    return { drafts, valid: drafts.every((d) => d.issues.length === 0) };
  }
  async download(r: RequestWithId, b: z.infer<typeof input>) {
    const p = await this.prepare(r, b);
    if (!p.valid) throw new UnprocessableEntityException();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(join(__dirname, '../../assets/tax-invoice-template.xlsx'));
    const sheet = workbook.worksheets[0]!;
    for (let i = 0; i < p.drafts.length; i++) {
      const d = p.drafts[i]!,
        s = d.sources[0]!,
        recipientEmails = emails(s.email);
      const cells: Array<string | number> = Array(59).fill('');
      Object.assign(cells, {
        0: '01',
        1: d.date.replaceAll('-', ''),
        2: supplier.businessNumber,
        4: supplier.companyName,
        5: supplier.ceoName,
        6: supplier.address,
        7: supplier.businessType,
        8: supplier.businessItem,
        9: supplier.email,
        10: s.businessNumber,
        12: s.companyName,
        13: s.ceoName,
        14: s.address,
        15: s.businessType,
        16: s.businessItem,
        17: recipientEmails[0] ?? '',
        18: recipientEmails[1] ?? '',
        19: Number(d.supply),
        20: Number(d.tax),
        22: d.date.slice(8, 10),
        23: d.item,
        25: 1,
        26: Number(d.supply),
        27: Number(d.supply),
        28: Number(d.tax),
        58: '02',
      });
      sheet.getRow(i + 7).values = cells;
    }
    return new StreamableFile(Buffer.from(await workbook.xlsx.writeBuffer()), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: 'attachment; filename="tax-invoices.xlsx"',
    });
  }
}
@ApiTags('dandorak-tax-export')
@Controller('dandorak/payment-requests/tax-invoice-excel')
export class TaxExportController {
  constructor(private readonly service: TaxExportService) {}
  @Post('preview')
  @Contract('DDK-091', { admin: true, body: input, response: preview })
  preview(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.prepare(r, parse(input, b));
  }
  @Post('download')
  @Contract('DDK-092', {
    admin: true,
    body: input,
    file: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  download(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.download(r, parse(input, b));
  }
}
