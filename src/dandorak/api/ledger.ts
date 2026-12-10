import { createHash } from 'node:crypto';
import { Body, Controller, Get, Injectable, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { JsonValue } from '../domain/idempotency';
import { recalculateLedger } from '../domain/ledger';
import { Contract } from './contract';
import { BusinessCommands } from './commands';
import { BusinessRepository, project } from './repository';
import {
  admin,
  date,
  id,
  intRange,
  match,
  pageFields,
  parse,
  signedMoney,
  version,
  z,
} from './validation';
import { mutationSchema, pageSchema, viewSchema } from './views';
const fields = [
  'id',
  'ledger_key',
  'order_id',
  'previous_balance',
  'order_amount',
  'payment_amount',
  'payment_date',
  'adjustment_amount',
  'current_balance',
  'memo',
  'created_at',
  'updated_at',
] as const;
const rowView = viewSchema('dandorak_ledger', fields).extend({ version: z.string() });
const query = z
  .object({
    ledgerKey: z.string().min(1).max(30),
    from: date.optional(),
    to: date.optional(),
    ...pageFields,
  })
  .strict();
const base = {
  ledgerKey: z.string().regex(/^\d{1,30}$/),
  orderId: id.nullable().optional(),
  orderAmount: signedMoney,
  paymentAmount: signedMoney,
  adjustmentAmount: signedMoney.default('0'),
  paymentDate: date.nullable().optional(),
  memo: z.string().max(16000).nullable().optional(),
};
const create = z.object(base).strict();
const update = z.object({ id, ...base }).strict();
const result = mutationSchema(
  z.object({ id: z.string(), version: z.string(), closingBalance: z.string() }).strict()
);
@Injectable()
export class LedgerService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands
  ) {}
  async entries(r: RequestWithId, q: z.infer<typeof query>) {
    admin(r);
    const args: Array<string | number> = [q.ledgerKey];
    let where = ' WHERE ledger_key=?';
    if (q.from) {
      where += ' AND payment_date>=?';
      args.push(q.from);
    }
    if (q.to) {
      where += ' AND payment_date<=?';
      args.push(q.to);
    }
    const page = await this.repo.paged(
      'SELECT * FROM dandorak_ledger' + where + ' ORDER BY id',
      'SELECT COUNT(*) AS total FROM dandorak_ledger' + where,
      args,
      q.page,
      q.pageSize
    );
    return {
      ...page,
      rows: page.rows.map((row) => ({ ...project(row, fields), version: version(row) })),
    };
  }
  async save(r: RequestWithId, b: z.infer<typeof create> | z.infer<typeof update>, action: string) {
    admin(r);
    return this.commands.execute(
      r,
      action,
      'ledger/' + b.ledgerKey,
      b as JsonValue,
      async () => admin(r),
      async (tx) => {
        await tx.sql.advisoryLock(
          'ta:ledger:' + createHash('sha256').update(b.ledgerKey).digest('hex').slice(0, 48)
        );
        const existing = await this.repo.rows(
          'SELECT * FROM dandorak_ledger WHERE ledger_key=? ORDER BY id FOR UPDATE',
          [b.ledgerKey],
          tx.sql
        );
        if (b.orderId) {
          const order = await this.repo.header(b.orderId, tx.sql, true);
          if (String(order.phone).replace(/\D/g, '') !== b.ledgerKey)
            throw new (await import('@nestjs/common')).UnprocessableEntityException();
        }
        const values = {
          ledger_key: b.ledgerKey,
          order_id: b.orderId ?? null,
          order_amount: intRange(b.orderAmount, -9223372036854775808n, 9223372036854775807n),
          payment_amount: intRange(b.paymentAmount, -9223372036854775808n, 9223372036854775807n),
          adjustment_amount: intRange(
            b.adjustmentAmount,
            -9223372036854775808n,
            9223372036854775807n
          ),
          payment_date: b.paymentDate ?? null,
          memo: b.memo ?? null,
        };
        let key: string;
        if ('id' in b) {
          const original = existing.find((x) => String(x.id) === b.id);
          if (!original) throw new (await import('@nestjs/common')).NotFoundException();
          match(r, original);
          key = b.id;
          await this.repo.update('dandorak_ledger', 'id', key, values, tx.sql);
        } else {
          const previous = String(existing.at(-1)?.current_balance ?? '0');
          const balance = recalculateLedger(previous, [
            {
              id: 'new',
              orderAmount: b.orderAmount,
              paymentAmount: b.paymentAmount,
              adjustmentAmount: b.adjustmentAmount,
            },
          ]).closingBalance;
          intRange(balance, -9223372036854775808n, 9223372036854775807n);
          key = await this.repo.insert(
            'dandorak_ledger',
            { ...values, previous_balance: previous, current_balance: balance },
            tx.sql
          );
        }
        let all = await this.repo.rows(
          'SELECT * FROM dandorak_ledger WHERE ledger_key=? ORDER BY id',
          [b.ledgerKey],
          tx.sql
        );
        if ('id' in b) {
          const plan = recalculateLedger(
            String(all[0]?.previous_balance ?? '0'),
            all.map((x) => ({
              id: String(x.id),
              orderAmount: String(x.order_amount),
              paymentAmount: String(x.payment_amount),
              adjustmentAmount: String(x.adjustment_amount),
            }))
          );
          for (const row of plan.rows) {
            intRange(row.currentBalance, -9223372036854775808n, 9223372036854775807n);
            await this.repo.update(
              'dandorak_ledger',
              'id',
              row.id,
              { previous_balance: row.previousBalance, current_balance: row.currentBalance },
              tx.sql
            );
          }
          all = await this.repo.rows(
            'SELECT * FROM dandorak_ledger WHERE ledger_key=? ORDER BY id',
            [b.ledgerKey],
            tx.sql
          );
        }
        return {
          id: key,
          version: version(all.find((x) => String(x.id) === key)!),
          closingBalance: String(all.at(-1)?.current_balance ?? '0'),
        };
      }
    );
  }
  async orders(r: RequestWithId, q: { ledgerKey: string }) {
    admin(r);
    return (
      await this.repo.rows(
        "SELECT h.id,h.phone,h.order_date FROM dandorak_order_header h WHERE REPLACE(REPLACE(h.phone,'-',''),' ','')=? ORDER BY h.order_date DESC,h.id DESC LIMIT 100",
        [q.ledgerKey]
      )
    ).map((row) => project(row, ['id', 'phone', 'order_date']));
  }
}
@ApiTags('dandorak-ledger')
@Controller('dandorak/ledger-management')
export class LedgerController {
  constructor(private readonly service: LedgerService) {}
  @Get('entries')
  @Contract('DDK-030', { admin: true, query, response: pageSchema(rowView) })
  entries(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.entries(r, parse(query, q));
  }
  @Get('orders')
  @Contract('DDK-029', {
    admin: true,
    query: z.object({ ledgerKey: z.string().regex(/^\d{1,30}$/) }).strict(),
    response: z.array(
      z.object({ id: z.string(), phone: z.string(), order_date: z.string().nullable() }).strict()
    ),
  })
  orders(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.orders(
      r,
      parse(z.object({ ledgerKey: z.string().regex(/^\d{1,30}$/) }).strict(), q)
    );
  }
  @Post()
  @Contract('DDK-031', { admin: true, body: create, mutation: true, response: result })
  create(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, parse(create, b), 'DDK-031');
  }
  @Patch()
  @Contract('DDK-032', {
    admin: true,
    body: update,
    mutation: true,
    versioned: true,
    response: result,
  })
  update(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, parse(update, b), 'DDK-032');
  }
}
