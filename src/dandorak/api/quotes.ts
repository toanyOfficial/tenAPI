import {
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { JsonValue } from '../domain/idempotency';
import { calculateIntegerQuote } from '../domain/quotes';
import { Contract } from './contract';
import { BusinessRepository, project } from './repository';
import { BusinessCommands } from './commands';
import { admin, id, intRange, match, money, owner, parse, version, z } from './validation';
import { mutationSchema, quoteFields, quoteLineFields, quoteLineView, quoteView } from './views';
const quoteDetail = quoteView.extend({ details: z.array(quoteLineView), version: z.string() });
const quoteQuery = z.object({ id }).strict();
const orderQuery = z.object({ orderId: id }).strict();
const quoteCreate = z.object({ order_header_id: id }).strict();
const lineInput = z
  .object({
    menu_name: z.string().min(1).max(100),
    quantity: z.number().int().min(1).max(2147483647),
    unit_price: money,
    sort_order: z.number().int().min(0).max(32767).default(1),
    memo: z.string().max(255).nullable().optional(),
  })
  .strict();
const quoteUpdate = z
  .object({
    quote_id: id,
    discount_amount: money.default('0'),
    title: z.string().max(100).nullable().optional(),
    client_name: z.string().max(100).nullable().optional(),
    phone: z.string().max(32).nullable().optional(),
    address: z.string().max(255).nullable().optional(),
    memo: z.string().max(16000).nullable().optional(),
    details: z.array(lineInput).min(1).max(100),
  })
  .strict();
const writeResult = mutationSchema(z.object({ id: z.string(), version: z.string() }).strict());
@Injectable()
export class QuoteService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async load(
    r: RequestWithId,
    quoteId: string,
    session?: import('../../database/mysql').SqlSession
  ) {
    const header = await this.repo.one(
      'SELECT * FROM dandorak_quote_header WHERE id=?',
      [quoteId],
      session
    );
    const order = await this.repo.header(String(header.order_header_id), session);
    owner(r, order.phone);
    const details = await this.repo.rows(
      'SELECT * FROM dandorak_quote_detail WHERE quote_header_id=? ORDER BY sort_order,id',
      [quoteId],
      session
    );
    return { header, details, version: version([header, details]) };
  }
  async detail(r: RequestWithId, quoteId: string) {
    const q = await this.load(r, quoteId);
    return {
      ...project(q.header, quoteFields),
      details: q.details.map((d) => project(d, quoteLineFields)),
      version: q.version,
    };
  }
  async byOrder(r: RequestWithId, orderId: string) {
    owner(r, (await this.repo.header(orderId)).phone);
    const quotes = await this.repo.rows(
      'SELECT * FROM dandorak_quote_header WHERE order_header_id=? ORDER BY id',
      [orderId]
    );
    return Promise.all(quotes.map((q) => this.detail(r, String(q.id))));
  }
  async create(r: RequestWithId, body: z.infer<typeof quoteCreate>) {
    admin(r);
    const orderId = body.order_header_id;
    return this.commands.execute(
      r,
      'DDK-098',
      'orders/' + orderId,
      body,
      async () => {
        owner(r, (await this.repo.header(orderId)).phone);
      },
      async (tx) => {
        const aggregate = await this.repo.order(orderId, tx.sql, true);
        if (aggregate.quotes.length) throw new ConflictException();
        const totals = calculateIntegerQuote(
          aggregate.details.map((d) => ({
            quantity: String(d.quantity),
            unitPrice: String(d.unit_price),
          })),
          '0'
        );
        intRange(totals.totalAmount, 0n, 2147483647n);
        const quoteId = await this.repo.insert(
          'dandorak_quote_header',
          {
            order_header_id: orderId,
            title: aggregate.header.title ?? null,
            phone: aggregate.header.phone,
            address: aggregate.header.roadAddress ?? aggregate.header.address ?? null,
            total_amount: totals.totalAmount,
            discount_amount: '0',
            final_amount: totals.finalAmount,
          },
          tx.sql
        );
        for (let i = 0; i < aggregate.details.length; i++) {
          const line = aggregate.details[i]!;
          await this.repo.insert(
            'dandorak_quote_detail',
            {
              quote_header_id: quoteId,
              menu_name: line.menu_name ?? '',
              quantity: Number(line.quantity),
              unit_price: Number(line.unit_price),
              line_amount: totals.lineAmounts[i]!,
              sort_order: i + 1,
            },
            tx.sql
          );
        }
        const result = await this.load(r, quoteId, tx.sql);
        return { id: quoteId, version: result.version };
      }
    );
  }
  async update(r: RequestWithId, body: z.infer<typeof quoteUpdate>) {
    admin(r);
    const initial = await this.load(r, body.quote_id);
    return this.commands.execute(
      r,
      'DDK-099',
      'quotes/' + body.quote_id,
      body as JsonValue,
      async () => {
        await this.load(r, body.quote_id);
      },
      async (tx) => {
        await this.repo.header(String(initial.header.order_header_id), tx.sql, true);
        const before = await this.load(r, body.quote_id, tx.sql);
        if (
          before.header.status !== 'initial' ||
          (
            await this.repo.rows(
              'SELECT id FROM dandorak_payment_order_map WHERE quote_id=?',
              [body.quote_id],
              tx.sql
            )
          ).length
        )
          throw new ConflictException();
        match(r, [before.header, before.details]);
        const totals = calculateIntegerQuote(
          body.details.map((d) => ({ quantity: String(d.quantity), unitPrice: d.unit_price })),
          body.discount_amount
        );
        intRange(totals.totalAmount, 0n, 2147483647n);
        intRange(totals.discountAmount, 0n, 2147483647n);
        for (const amount of totals.lineAmounts) intRange(amount, 0n, 2147483647n);
        const fields: Record<string, string | number | null> = {
          total_amount: totals.totalAmount,
          discount_amount: totals.discountAmount,
          final_amount: totals.finalAmount,
          is_edited: 1,
        };
        for (const key of ['title', 'client_name', 'phone', 'address', 'memo'] as const)
          if (body[key] !== undefined) fields[key] = body[key]!;
        await this.repo.update('dandorak_quote_header', 'id', body.quote_id, fields, tx.sql);
        await this.repo.rows(
          'UPDATE dandorak_quote_header SET first_edited_at=COALESCE(first_edited_at,CURRENT_TIMESTAMP),last_edited_at=CURRENT_TIMESTAMP WHERE id=?',
          [body.quote_id],
          tx.sql
        );
        await this.repo.rows(
          'DELETE FROM dandorak_quote_detail WHERE quote_header_id=?',
          [body.quote_id],
          tx.sql
        );
        for (let i = 0; i < body.details.length; i++) {
          const d = body.details[i]!;
          intRange(d.unit_price, 0n, 2147483647n);
          await this.repo.insert(
            'dandorak_quote_detail',
            {
              quote_header_id: body.quote_id,
              menu_name: d.menu_name,
              quantity: d.quantity,
              unit_price: d.unit_price,
              sort_order: d.sort_order,
              line_amount: totals.lineAmounts[i]!,
              memo: d.memo ?? null,
            },
            tx.sql
          );
        }
        const after = await this.load(r, body.quote_id, tx.sql);
        return { id: body.quote_id, version: after.version };
      }
    );
  }
}
@ApiTags('dandorak-quotes')
@Controller('dandorak')
export class QuoteController {
  constructor(private readonly service: QuoteService) {}
  @Get('quote/detail')
  @Contract('DDK-096', { query: quoteQuery, response: quoteDetail })
  detail(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.detail(r, parse(quoteQuery, q).id);
  }
  @Get('quote/by-order')
  @Contract('DDK-097', { query: orderQuery, response: z.array(quoteDetail) })
  byOrder(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.byOrder(r, parse(orderQuery, q).orderId);
  }
  @Post('quote')
  @Contract('DDK-098', { admin: true, body: quoteCreate, mutation: true, response: writeResult })
  create(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.create(r, parse(quoteCreate, b));
  }
  @Put('quote')
  @Contract('DDK-099', {
    admin: true,
    body: quoteUpdate,
    mutation: true,
    versioned: true,
    response: writeResult,
  })
  update(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.update(r, parse(quoteUpdate, b));
  }
}
