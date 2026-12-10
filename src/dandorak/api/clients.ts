import { Body, Controller, Get, Injectable, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { Contract } from './contract';
import { BusinessRepository, project } from './repository';
import { actor, admin, date, id, owner, pageFields, parse, z } from './validation';
import {
  clientFields,
  clientView,
  orderFields,
  orderView,
  pageSchema,
  paymentFields,
  paymentView,
} from './views';
import { CatalogService } from './catalog';
import { ReferenceService } from './reference';
const historyQuery = z.object({ clientId: id, ...pageFields }).strict();
const profileQuery = z.object({ phone: z.string().min(1).max(32) }).strict();
const profileView = z
  .object({
    orderId: z.string().nullable(),
    channelNickname: z.string().nullable(),
    requests: z.array(paymentView),
  })
  .strict();
const range = z
  .object({
    clientId: id,
    startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    endMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  })
  .strict()
  .refine(
    (q) =>
      q.endMonth >= q.startMonth &&
      Date.parse(q.endMonth + '-01') - Date.parse(q.startMonth + '-01') <= 366 * 86400000
  );
@Injectable()
export class ClientService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly reference: ReferenceService,
    private readonly catalog: CatalogService
  ) {}
  async client(r: RequestWithId, key: string) {
    const row = await this.repo.one('SELECT * FROM dandorak_client WHERE id=?', [key]);
    owner(r, row.phone);
    return row;
  }
  async identity(r: RequestWithId, value: string) {
    owner(r, value);
    return (
      await this.repo.rows(
        'SELECT id,phone,title,manager_name,manager_phone FROM dandorak_client WHERE phone=? OR manager_phone=? ORDER BY id',
        [value, value]
      )
    ).map((x) => project(x, ['id', 'phone', 'title', 'manager_name', 'manager_phone']));
  }
  async bootstrap(r: RequestWithId, q: { page: number; pageSize: number }) {
    const a = actor(r);
    const where = a.user.role === 'CUSTOMER' ? ' WHERE phone=?' : '';
    const args = a.user.role === 'CUSTOMER' ? [a.user.phone!] : [];
    const clients = await this.repo.paged(
      'SELECT * FROM dandorak_client' + where + ' ORDER BY id',
      'SELECT COUNT(*) AS total FROM dandorak_client' + where,
      args,
      q.page,
      q.pageSize
    );
    return {
      clients: { ...clients, rows: clients.rows.map((row) => project(row, clientFields)) },
      servicePrices: await this.reference.prices(),
      menus: await this.catalog.products(r, a.user.phone, a.user.role === 'ADMIN'),
    };
  }
  async history(r: RequestWithId, q: z.infer<typeof historyQuery>) {
    const client = await this.client(r, q.clientId);
    const result = await this.repo.paged(
      'SELECT * FROM dandorak_order_header WHERE phone=? ORDER BY order_date DESC,id DESC',
      'SELECT COUNT(*) AS total FROM dandorak_order_header WHERE phone=?',
      [client.phone],
      q.page,
      q.pageSize
    );
    return { ...result, rows: result.rows.map((row) => project(row, orderFields)) };
  }
  async profile(r: RequestWithId, phone: string) {
    owner(r, phone);
    const orders = await this.repo.rows(
      'SELECT id,channel_nickname FROM dandorak_order_header WHERE phone=? ORDER BY order_date DESC,id DESC LIMIT 1',
      [phone]
    );
    if (!orders[0]) return { orderId: null, channelNickname: null, requests: [] };
    return {
      orderId: String(orders[0].id),
      channelNickname: orders[0].channel_nickname ?? null,
      requests: (
        await this.repo.rows(
          'SELECT id,order_id,payment_method,receipt_type,requested_at,completed_yn,tax_completed_yn FROM order_payment_request WHERE order_id=? ORDER BY id',
          [orders[0].id]
        )
      ).map((x) => project(x, paymentFields)),
    };
  }
  async clientProfile(r: RequestWithId, key: string) {
    return this.profile(r, String((await this.client(r, key)).phone));
  }
  async settlement(r: RequestWithId, q: z.infer<typeof range>) {
    const client = await this.client(r, q.clientId);
    return (
      await this.repo.rows(
        "SELECT DATE_FORMAT(CONVERT_TZ(h.order_date,'+00:00','+09:00'),'%Y-%m') AS month,SUM(d.quantity*d.unit_price) AS amount FROM dandorak_order_header h JOIN dandorak_order_detail d ON d.header_id=h.id WHERE h.phone=? AND h.cancel_yn=0 AND h.order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND h.order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 MONTH) GROUP BY month ORDER BY month",
        [client.phone, q.startMonth + '-01', q.endMonth + '-01']
      )
    ).map((x) => ({ month: String(x.month), amount: String(x.amount) }));
  }
  async invoiceRange(r: RequestWithId, q: z.infer<typeof range>) {
    const client = await this.client(r, q.clientId);
    return (
      await this.repo.rows(
        'SELECT id FROM dandorak_order_header WHERE phone=? AND cancel_yn=0 AND order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 MONTH) ORDER BY order_date,id',
        [client.phone, q.startMonth + '-01', q.endMonth + '-01']
      )
    ).map((x) => String(x.id));
  }
}
@ApiTags('dandorak-clients')
@Controller('dandorak')
export class ClientController {
  constructor(private readonly service: ClientService) {}
  @Post('identity/resolve')
  @Contract('DDK-135', {
    body: z.object({ value: z.string().min(1).max(32) }).strict(),
    response: z.array(
      z
        .object({
          id: z.number(),
          phone: z.string(),
          title: z.string().nullable(),
          manager_name: z.string().nullable(),
          manager_phone: z.string(),
        })
        .strict()
    ),
  })
  identity(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.identity(
      r,
      parse(z.object({ value: z.string().min(1).max(32) }).strict(), b).value
    );
  }
  @Get('regular-orders/bootstrap')
  @Contract('DDK-108', {
    query: z.object(pageFields).strict(),
    response: z
      .object({
        clients: pageSchema(clientView),
        servicePrices: z.object({ delivery: z.number(), pickup: z.number() }).strict(),
        menus: z.array(
          z
            .object({
              itemId: z.string(),
              categoryId: z.number(),
              categoryName: z.string(),
              name: z.string(),
              longName: z.string(),
              price: z.number(),
              itemType: z.string(),
              seq: z.number(),
              includedItemSetJson: z.string().nullable(),
            })
            .strict()
        ),
      })
      .strict(),
  })
  bootstrap(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.bootstrap(r, parse(z.object(pageFields).strict(), q));
  }
  @Get('regular-orders/history')
  @Contract('DDK-109', { query: historyQuery, response: pageSchema(orderView) })
  history(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.history(r, parse(historyQuery, q));
  }
  @Get('orders/payment-profile')
  @Contract('DDK-060', { query: profileQuery, response: profileView })
  profile(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.profile(r, parse(profileQuery, q).phone);
  }
  @Get('regular-orders/payment-profile')
  @Contract('DDK-110', { query: z.object({ clientId: id }).strict(), response: profileView })
  clientProfile(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.clientProfile(r, parse(z.object({ clientId: id }).strict(), q).clientId);
  }
  @Get('regular-orders/settlement')
  @Contract('DDK-111', {
    query: range,
    response: z.array(z.object({ month: z.string(), amount: z.string() }).strict()),
  })
  settlement(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.settlement(r, parse(range, q));
  }
  @Get('regular-orders/invoice-range')
  @Contract('DDK-112', { query: range, response: z.array(z.string()) })
  range(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.invoiceRange(r, parse(range, q));
  }
}
