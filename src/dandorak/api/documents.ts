import {
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Param,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { BusinessRepository, project } from './repository';
import { QuoteService } from './quotes';
import { Contract } from './contract';
import { admin, date, id, money, owner, pageFields, parse, z } from './validation';
import {
  orderFields,
  orderView,
  pageSchema,
  quoteFields,
  quoteLineFields,
  quoteLineView,
  quoteView,
} from './views';
const line = z
  .object({
    menuName: z.string().trim().min(1).max(100),
    quantity: z.number().int().min(1).max(32767),
    unitPrice: money,
  })
  .strict();
const draft = z
  .object({
    orderId: z.string(),
    quoteId: z.string(),
    title: z.string().nullable(),
    clientName: z.string().nullable(),
    phone: z.string().nullable(),
    address: z.string().nullable(),
    lines: z.array(line),
    total: z.string(),
    discount: z.string(),
    final: z.string(),
  })
  .strict();
const quoteQuery = z.object({ id }).strict();
const range = z
  .object({
    orderId: id,
    offset: z.coerce.number().int().min(0).max(10000).default(0),
    ...pageFields,
  })
  .strict();
const combined = z
  .object({
    quoteIds: z.array(id).min(1).max(100),
    clientTitle: z.string().max(100),
    quoteDate: date,
  })
  .strict();
const escape = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!
  );
function table(d: z.infer<typeof draft>, heading: string) {
  return `<section><h1>${escape(heading)}</h1><h2>${escape(d.clientName ?? d.title)}</h2><p>${escape(d.phone)} ${escape(d.address)}</p><table><thead><tr><th>품명</th><th>수량</th><th>단가(원)</th><th>금액(원)</th></tr></thead><tbody>${d.lines.map((l) => `<tr><td>${escape(l.menuName)}</td><td>${l.quantity}</td><td>${l.unitPrice}</td><td>${BigInt(l.unitPrice) * BigInt(l.quantity)}</td></tr>`).join('')}</tbody></table><p>합계 ${d.total}원 / 할인 ${d.discount}원 / 최종 ${d.final}원</p></section>`;
}
function html(content: string, name: string) {
  return new StreamableFile(
    Buffer.from(
      `<!doctype html><html lang="ko"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escape(name)}</title><style>body{font-family:sans-serif}table{border-collapse:collapse}td,th{border:1px solid;padding:.5em}section{break-after:page}</style><body>${content}</body></html>`
    ),
    { type: 'text/html; charset=utf-8', disposition: `inline; filename="${name}.html"` }
  );
}
@Injectable()
export class DocumentService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly quotes: QuoteService
  ) {}
  async quote(r: RequestWithId, key: string): Promise<z.infer<typeof draft>> {
    const q = await this.quotes.load(r, key);
    return {
      orderId: String(q.header.order_header_id),
      quoteId: key,
      title: q.header.title ?? null,
      clientName: q.header.client_name ?? null,
      phone: q.header.phone ?? null,
      address: q.header.address ?? null,
      lines: q.details.map((l) => ({
        menuName: String(l.menu_name),
        quantity: Number(l.quantity),
        unitPrice: String(l.unit_price),
      })),
      total: String(q.header.total_amount),
      discount: String(q.header.discount_amount),
      final: String(q.header.final_amount),
    };
  }
  async order(r: RequestWithId, key: string) {
    owner(r, (await this.repo.header(key)).phone);
    const rows = await this.repo.rows(
      'SELECT id FROM dandorak_quote_header WHERE order_header_id=? ORDER BY is_edited,id',
      [key]
    );
    if (!rows[0]) throw new ConflictException();
    return this.quote(r, String(rows[0].id));
  }
  async compare(r: RequestWithId, key: string, edited?: z.infer<typeof line>[]) {
    admin(r);
    const candidate = await this.repo.one(
      'SELECT id FROM dandorak_quote_header WHERE order_header_id=? ORDER BY is_edited DESC,id LIMIT 1',
      [key]
    );
    const d = await this.quote(r, String(candidate.id));
    if (edited) {
      d.lines = edited;
      d.total = edited
        .reduce((n, l) => n + BigInt(l.unitPrice) * BigInt(l.quantity), 0n)
        .toString();
      d.discount = '0';
      d.final = d.total;
    }
    return d;
  }
  async candidates(r: RequestWithId, q: z.infer<typeof range>) {
    admin(r);
    const header = await this.repo.header(q.orderId);
    const result = await this.repo.paged(
      'SELECT * FROM dandorak_order_header WHERE phone=? AND cancel_yn=0 ORDER BY order_date,id',
      'SELECT COUNT(*) AS total FROM dandorak_order_header WHERE phone=? AND cancel_yn=0',
      [header.phone],
      q.page,
      q.pageSize
    );
    const offset = (q.page - 1) * q.pageSize + q.offset;
    const orders = await this.repo.rows(
      'SELECT * FROM dandorak_order_header WHERE phone=? AND cancel_yn=0 ORDER BY order_date,id LIMIT ? OFFSET ?',
      [header.phone, q.pageSize, offset]
    );
    const rows = [];
    for (const order of orders) {
      const quotes = await this.repo.rows(
        'SELECT * FROM dandorak_quote_header WHERE order_header_id=? ORDER BY is_edited,id',
        [order.id]
      );
      rows.push({
        ...project(order, orderFields),
        quotes: quotes.map((quote) => project(quote, quoteFields)),
      });
    }
    return { ...result, rows };
  }

  async combined(r: RequestWithId, b: z.infer<typeof combined>) {
    admin(r);
    if (new Set(b.quoteIds).size !== b.quoteIds.length) throw new ConflictException();
    const docs = [];
    for (const key of b.quoteIds) docs.push(await this.quote(r, key));
    return html(
      `<h1>${escape(b.clientTitle)}</h1><p>${escape(b.quoteDate)}</p>${docs.map((d) => table(d, '통합견적')).join('')}<p>최종 합계 ${docs.reduce((n, d) => n + BigInt(d.final), 0n)}원</p>`,
      'consolidated-quote'
    );
  }
  async batch(r: RequestWithId, ids: string[]) {
    const docs = [];
    for (const key of ids) docs.push(await this.order(r, key));
    return html(docs.map((d) => table(d, '거래명세서')).join(''), 'invoices');
  }
}
@ApiTags('dandorak-documents')
@Controller('dandorak')
export class DocumentController {
  constructor(private readonly service: DocumentService) {}
  @Get('invoice')
  @Contract('DDK-026', { query: quoteQuery, file: 'text/html' })
  invoice(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service
      .quote(r, parse(quoteQuery, q).id)
      .then((d) => html(table(d, '거래명세서'), 'invoice'));
  }
  @Get('quote/print')
  @Contract('DDK-095', {
    query: quoteQuery.extend({ watermark: z.string().max(100).optional() }),
    file: 'text/html',
  })
  print(@Req() r: RequestWithId, @Query() q: unknown) {
    const value = parse(quoteQuery.extend({ watermark: z.string().max(100).optional() }), q);
    return this.service
      .quote(r, value.id)
      .then((d) =>
        html(
          (value.watermark ? `<p>${escape(value.watermark)}</p>` : '') + table(d, '견적서'),
          'quote'
        )
      );
  }
  @Get('order-lookup/consolidated-quote')
  @Contract('DDK-048', {
    admin: true,
    query: range,
    response: pageSchema(orderView.extend({ quotes: z.array(quoteView) })),
  })
  candidates(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.candidates(r, parse(range, q));
  }
  @Post('order-lookup/consolidated-quote')
  @Contract('DDK-049', { admin: true, body: combined, file: 'text/html' })
  combined(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.combined(r, parse(combined, b));
  }
  @Get('order-lookup/:id/comparative-quote/draft')
  @Contract('DDK-042', { admin: true, response: draft })
  draft(@Req() r: RequestWithId, @Param('id') key: unknown) {
    return this.service.compare(r, parse(id, key));
  }
  @Get('order-lookup/:id/comparative-quote/html')
  @Contract('DDK-043', { admin: true, file: 'text/html' })
  compare(@Req() r: RequestWithId, @Param('id') key: unknown) {
    return this.service
      .compare(r, parse(id, key))
      .then((d) => html(table(d, '비교견적 초안'), 'comparative-quote'));
  }
  @Post('order-lookup/:id/comparative-quote')
  @Contract('DDK-044', {
    admin: true,
    body: z.object({ lines: z.array(line).min(1).max(100) }).strict(),
    file: 'text/html',
  })
  edited(@Req() r: RequestWithId, @Param('id') key: unknown, @Body() b: unknown) {
    return this.service
      .compare(
        r,
        parse(id, key),
        parse(z.object({ lines: z.array(line).min(1).max(100) }).strict(), b).lines
      )
      .then((d) => html(table(d, '비교견적 초안'), 'comparative-quote'));
  }
  @Get('regular-orders/invoice-batch')
  @Contract('DDK-107', {
    query: z
      .object({
        ids: z
          .string()
          .max(2100)
          .transform((s) => parse(z.array(id).min(1).max(100), s.split(','))),
      })
      .strict(),
    file: 'text/html',
  })
  batch(@Req() r: RequestWithId, @Query() q: unknown) {
    const value = parse(z.object({ ids: z.string().max(2100) }).strict(), q);
    return this.service.batch(r, parse(z.array(id).min(1).max(100), value.ids.split(',')));
  }
}
