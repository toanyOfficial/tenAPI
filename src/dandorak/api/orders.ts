import { Body, Controller, Get, Injectable, Patch, Param, Put, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequestWithId } from '../../common/http';
import { JsonValue } from '../domain/idempotency';
import { AvailabilityRepository, orderSlot } from './availability.repository';
import { Contract } from './contract';
import { BusinessRepository, project } from './repository';
import { BusinessCommands } from './commands';
import { actor, admin, date, dayQuery, id, match, owner, pageFields, parse, z } from './validation';
import {
  detailFields,
  detailView,
  orderFields,
  orderView,
  pageSchema,
  paymentFields,
  paymentView,
  quoteFields,
  quoteView,
  mutationSchema,
} from './views';
export const orderDetailResponse = z
  .object({
    order: orderView,
    items: z.array(detailView),
    quotes: z.array(quoteView),
    paymentRequests: z.array(paymentView),
    version: z.string(),
  })
  .strict();
const byId = z.object({ id }).strict();
const orderSearch = z
  .object({
    startDate: date.optional(),
    endDate: date.optional(),
    date: date.optional(),
    phone: z.string().max(32).optional(),
    title: z.string().max(255).optional(),
    ...pageFields,
  })
  .strict();
const idResult = z.object({ id: z.string(), version: z.string() }).strict();
const addressFields = {
  roadAddress: z.string().max(128).nullable().optional(),
  address: z.string().max(128).nullable().optional(),
  detailedAddress: z.string().max(255).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
};
const addressBody = z
  .object({ headerId: id, ...addressFields })
  .strict()
  .refine((v) => (v.latitude === null) === (v.longitude === null));
const assignmentBody = z
  .object({
    headerId: id,
    senderId: z.number().int().min(1).max(127).nullable(),
    idx: z.number().int().min(0).max(32767).nullable(),
    departTime: z
      .string()
      .regex(/^([01]\d|2[0-3])[0-5]\d$/)
      .nullable()
      .optional(),
  })
  .strict();
const kitchenBody = z
  .object({
    headerId: id,
    senderId: z.number().int().min(1).max(127).nullable(),
    idx: z.number().int().min(0).max(32767).nullable(),
  })
  .strict();
const deliveryBody = z
  .object({
    id,
    date: date.optional(),
    orderTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    checklistIds: z.array(z.number().int().positive().max(4294967295)).max(100).optional(),
    remarks: z.string().max(16000).nullable().optional(),
    completeFlag: z.enum(['0', '1']).optional(),
    idx: z.number().int().min(0).max(32767).nullable().optional(),
    title: z.string().max(255).nullable().optional(),
    sender: z.number().int().min(1).max(127).nullable().optional(),
    departTime: z
      .string()
      .regex(/^([01]\d|2[0-3])[0-5]\d$/)
      .nullable()
      .optional(),
    receiver: z.string().max(16).nullable().optional(),
  })
  .strict();
const auditBody = z
  .object({
    recordId: id,
    deliveryLocation: z.string().max(255).nullable().optional(),
    remarks: z.string().max(5000).nullable().optional(),
    checklistIds: z.array(z.number().int().positive().max(4294967295)).max(100).optional(),
  })
  .strict();
const dailyResponse = z
  .object({
    orders: z.array(orderView),
    itemQuantities: z.array(z.object({ itemId: z.string(), quantity: z.string() }).strict()),
    quoteTotal: z.string(),
    categoryQuantities: z.array(
      z.object({ categoryId: z.string(), quantity: z.string() }).strict()
    ),
    senders: z.array(
      z
        .object({ id: z.number().int(), name: z.string().nullable(), phone: z.string().nullable() })
        .strict()
    ),
  })
  .strict();
@Injectable()
export class OrderService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly commands: BusinessCommands,
    private readonly availability: AvailabilityRepository
  ) {}
  async detail(r: RequestWithId, orderId: string) {
    const data = await this.repo.order(orderId);
    owner(r, data.header.phone);
    return {
      order: project(data.header, orderFields),
      items: data.details.map((d) => project(d, detailFields)),
      quotes: data.quotes.map((q) => project(q, quoteFields)),
      paymentRequests: data.payments.map((p) => project(p, paymentFields)),
      version: data.version,
    };
  }
  async list(r: RequestWithId, q: z.infer<typeof orderSearch>) {
    const principal = actor(r);
    if (q.phone) owner(r, q.phone);
    const clauses: string[] = [];
    const args: Array<string | number> = [];
    const phone = principal.user.role === 'CUSTOMER' ? principal.user.phone : q.phone;
    if (phone) {
      clauses.push('phone = ?');
      args.push(phone);
    }
    if (q.date) {
      clauses.push(
        'order_date >= DATE_SUB(?,INTERVAL 9 HOUR) AND order_date < DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY)'
      );
      args.push(q.date, q.date);
    }
    if (q.startDate) {
      clauses.push('order_date >= DATE_SUB(?,INTERVAL 9 HOUR)');
      args.push(q.startDate);
    }
    if (q.endDate) {
      clauses.push('order_date < DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY)');
      args.push(q.endDate);
    }
    if (q.title) {
      clauses.push('title LIKE ?');
      args.push('%' + q.title + '%');
    }
    const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
    const result = await this.repo.paged(
      'SELECT ' +
        orderFields.map((x) => '`' + x + '`').join(',') +
        ' FROM dandorak_order_header' +
        where +
        ' ORDER BY order_date DESC,id DESC',
      'SELECT COUNT(*) AS total FROM dandorak_order_header' + where,
      args,
      q.page,
      q.pageSize
    );
    return { ...result, rows: result.rows.map((row) => project(row, orderFields)) };
  }
  async duplicates(r: RequestWithId, q: { phone: string; date: string }) {
    owner(r, q.phone);
    const rows = await this.repo.rows(
      'SELECT id,cancel_yn FROM dandorak_order_header WHERE phone=? AND order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY) ORDER BY id',
      [q.phone, q.date, q.date]
    );
    return {
      duplicate: rows.some((x) => Number(x.cancel_yn) === 0),
      orders: rows.map((x) => ({ id: String(x.id), cancelled: Number(x.cancel_yn) !== 0 })),
    };
  }
  async daily(r: RequestWithId, day: string) {
    admin(r);
    const orders = await this.repo.rows(
      'SELECT * FROM dandorak_order_header WHERE order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY) AND cancel_yn=0 ORDER BY idx IS NULL,idx,id',
      [day, day]
    );
    const quantities = await this.repo.rows(
      'SELECT d.item_id AS itemId,SUM(d.quantity) AS quantity FROM dandorak_order_detail d JOIN dandorak_order_header h ON h.id=d.header_id WHERE h.order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND h.order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY) AND h.cancel_yn=0 GROUP BY d.item_id ORDER BY d.item_id',
      [day, day]
    );
    const totals = await this.repo.rows(
      'SELECT COALESCE(SUM(q.final_amount),0) AS total FROM dandorak_quote_header q JOIN dandorak_order_header h ON h.id=q.order_header_id WHERE h.order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND h.order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY) AND h.cancel_yn=0',
      [day, day]
    );
    const categories = await this.repo.rows(
      'SELECT p.category_id AS categoryId,SUM(d.quantity) AS quantity FROM dandorak_order_detail d JOIN dandorak_order_header h ON h.id=d.header_id JOIN (SELECT DISTINCT category_id,item_id FROM dandorak_item_position) p ON p.item_id=d.item_id WHERE h.order_date>=DATE_SUB(?,INTERVAL 9 HOUR) AND h.order_date<DATE_ADD(DATE_SUB(?,INTERVAL 9 HOUR),INTERVAL 1 DAY) AND h.cancel_yn=0 GROUP BY p.category_id ORDER BY p.category_id',
      [day, day]
    );
    return {
      categoryQuantities: categories.map((x) => ({
        categoryId: String(x.categoryId),
        quantity: String(x.quantity),
      })),
      orders: orders.map((o) => project(o, orderFields)),
      itemQuantities: quantities.map((x) => ({
        itemId: String(x.itemId),
        quantity: String(x.quantity),
      })),
      quoteTotal: String(totals[0]?.total ?? '0'),
      senders: (await this.repo.rows('SELECT id,name,phone FROM dandorak_sender ORDER BY id')).map(
        (x) => project(x, ['id', 'name', 'phone'])
      ),
    };
  }
  async patchHeader(
    r: RequestWithId,
    action: string,
    orderId: string,
    fields: Record<string, string | number | boolean | null>,
    input: JsonValue,
    changes?: { orderTime?: string; date?: string; checklistIds?: number[] }
  ) {
    admin(r);
    return this.commands.execute(
      r,
      action,
      'orders/' + orderId,
      input,
      async () => admin(r),
      async (tx) => {
        const before = await this.repo.order(orderId, tx.sql, true);
        owner(r, before.header.phone);
        match(r, [before.header, before.details, before.quotes, before.payments]);
        if (fields.sender !== undefined && fields.sender !== null)
          await this.repo.one('SELECT id FROM dandorak_sender WHERE id=?', [fields.sender], tx.sql);
        if (fields.remarks !== undefined || changes?.checklistIds) {
          let meta: Record<string, JsonValue> = {};
          try {
            const raw = JSON.parse(String(before.header.remarks));
            meta =
              raw && typeof raw === 'object' && !Array.isArray(raw)
                ? raw
                : { remarks: String(before.header.remarks ?? '') };
          } catch {
            meta = { remarks: String(before.header.remarks ?? '') };
          }
          if (fields.remarks !== undefined) meta.remarks = fields.remarks;
          if (changes?.checklistIds) {
            const keys = [...new Set(changes.checklistIds)];
            const old = Array.isArray(meta.checklist) ? meta.checklist.map(String) : [];
            if (old.includes('3') !== keys.includes(3))
              throw new (await import('@nestjs/common')).ConflictException();
            if (
              keys.length &&
              (
                await this.repo.rows(
                  'SELECT id FROM dandorak_checklist WHERE id IN (' +
                    keys.map(() => '?').join(',') +
                    ')',
                  keys,
                  tx.sql
                )
              ).length !== keys.length
            )
              throw new (await import('@nestjs/common')).UnprocessableEntityException();
            meta.checklist = keys.map(String);
          }
          fields.remarks = JSON.stringify(meta);
        }
        const oldSlot = orderSlot(String(before.header.order_date));
        let newSlot: ReturnType<typeof orderSlot> = null;
        if (changes?.orderTime) {
          const day =
            changes.date ??
            new Date(
              Date.parse(String(before.header.order_date).replace(' ', 'T') + 'Z') + 9 * 3600000
            )
              .toISOString()
              .slice(0, 10);
          fields.order_date = new Date(day + 'T' + changes.orderTime + ':00+09:00')
            .toISOString()
            .slice(0, 19)
            .replace('T', ' ');
          newSlot = orderSlot(String(fields.order_date));
          await this.availability.lockSlots(
            [oldSlot, newSlot].filter((s): s is NonNullable<typeof s> => s !== null),
            tx.sql
          );
        }
        await this.repo.update('dandorak_order_header', 'id', orderId, fields, tx.sql);
        if (changes?.orderTime)
          for (const slot of [oldSlot, newSlot])
            if (slot) await this.availability.refresh(slot, tx.sql);
        const after = await this.repo.order(orderId, tx.sql);
        return { id: orderId, version: after.version };
      }
    );
  }
  async audit(
    r: RequestWithId,
    b: {
      recordId: string;
      deliveryLocation?: string | null;
      remarks?: string | null;
      checklistIds?: number[];
    }
  ) {
    admin(r);
    return this.commands.execute(
      r,
      'DDK-039',
      'orders/' + b.recordId,
      b as JsonValue,
      async () => admin(r),
      async (tx) => {
        const before = await this.repo.order(b.recordId, tx.sql, true);
        match(r, [before.header, before.details, before.quotes, before.payments]);
        let metadata: Record<string, JsonValue> = {};
        try {
          const value = JSON.parse(String(before.header.remarks));
          if (value && typeof value === 'object' && !Array.isArray(value)) metadata = value;
          else metadata = { remarks: String(before.header.remarks ?? '') };
        } catch {
          metadata = { remarks: String(before.header.remarks ?? '') };
        }
        const fields: Record<string, string | number | null> = {};
        if (b.deliveryLocation !== undefined) fields.detailedAddress = b.deliveryLocation;
        if (b.remarks !== undefined) metadata.remarks = b.remarks;
        if (b.checklistIds !== undefined) {
          const ids = [...new Set(b.checklistIds)];
          if (ids.length) {
            const found = await this.repo.rows(
              'SELECT id FROM dandorak_checklist WHERE id IN (' +
                ids.map(() => '?').join(',') +
                ')',
              ids,
              tx.sql
            );
            if (found.length !== ids.length)
              throw new (await import('@nestjs/common')).UnprocessableEntityException();
          }
          // Changing pickup changes fees: callers must use the full shared order mutation for that change.
          const old = Array.isArray(metadata.checklist) ? metadata.checklist.map(String) : [];
          if (old.includes('3') !== ids.includes(3))
            throw new (await import('@nestjs/common')).ConflictException();
          metadata.checklist = ids.map(String);
        }
        fields.remarks = JSON.stringify(metadata);
        await this.repo.update('dandorak_order_header', 'id', b.recordId, fields, tx.sql);
        return { id: b.recordId, version: (await this.repo.order(b.recordId, tx.sql)).version };
      }
    );
  }
  async notifications(r: RequestWithId) {
    admin(r);
    return (
      await this.repo.rows(
        'SELECT * FROM dandorak_order_header WHERE notify_status=1 ORDER BY order_date,id LIMIT 100'
      )
    ).map((o) => project(o, orderFields));
  }
  async contacts(r: RequestWithId, q: { orderId: string }) {
    const h = await this.repo.header(q.orderId);
    owner(r, h.phone);
    if (h.sender === null) return { sender: null };
    const sender = await this.repo.one('SELECT id,name,phone FROM dandorak_sender WHERE id=?', [
      h.sender,
    ]);
    return { sender: project(sender, ['id', 'name', 'phone']) };
  }
}
@ApiTags('dandorak-orders')
@Controller('dandorak')
export class OrderController {
  constructor(private readonly service: OrderService) {}
  @Get('customer/duplicate-orders')
  @Contract('DDK-005', {
    query: z.object({ phone: z.string().min(1).max(32), date }).strict(),
    response: z
      .object({
        duplicate: z.boolean(),
        orders: z.array(z.object({ id: z.string(), cancelled: z.boolean() }).strict()),
      })
      .strict(),
  })
  duplicate(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.duplicates(
      r,
      parse(z.object({ phone: z.string().min(1).max(32), date }).strict(), q)
    );
  }
  @Get('customer/orders')
  @Contract('DDK-009', { query: orderSearch, response: pageSchema(orderView) })
  customerOrders(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(orderSearch, q));
  }
  @Get('order-lookup')
  @Contract('DDK-050', { query: orderSearch, response: pageSchema(orderView) })
  lookup(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(orderSearch, q));
  }
  @Get('orders/history')
  @Contract('DDK-061', { query: orderSearch, response: pageSchema(orderView) })
  history(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(orderSearch, q));
  }
  @Get('orders/recent')
  @Contract('DDK-062', { query: orderSearch, response: pageSchema(orderView) })
  recent(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(orderSearch, q));
  }
  @Get('orders/by-date')
  @Contract('DDK-063', { query: dayQuery, response: pageSchema(orderView) })
  byDate(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.list(r, parse(dayQuery, q));
  }
  @Get('admin-orders')
  @Contract('DDK-001', { admin: true, query: z.object({ date }).strict(), response: dailyResponse })
  daily(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.daily(r, parse(z.object({ date }).strict(), q).date);
  }
  @Get('delivery-map')
  @Contract('DDK-012', { admin: true, query: z.object({ date }).strict(), response: dailyResponse })
  map(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.daily(r, parse(z.object({ date }).strict(), q).date);
  }
  @Get('delivery')
  @Contract('DDK-016', { admin: true, query: z.object({ date }).strict(), response: dailyResponse })
  delivery(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.daily(r, parse(z.object({ date }).strict(), q).date);
  }
  @Get('kitchen')
  @Contract('DDK-027', { admin: true, query: z.object({ date }).strict(), response: dailyResponse })
  kitchen(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.daily(r, parse(z.object({ date }).strict(), q).date);
  }
  @Get('order-audit')
  @Contract('DDK-038', { admin: true, query: z.object({ date }).strict(), response: dailyResponse })
  audit(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.daily(r, parse(z.object({ date }).strict(), q).date);
  }
  @Get('order-detail')
  @Contract('DDK-040', { query: byId, response: orderDetailResponse })
  detail(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.detail(r, parse(byId, q).id);
  }
  @Get('order-lookup/:id')
  @Contract('DDK-046', { response: orderDetailResponse })
  lookupDetail(@Req() r: RequestWithId, @Param('id') value: unknown) {
    return this.service.detail(r, parse(id, value));
  }
  @Get('orders/:orderId')
  @Contract('DDK-056', { response: orderDetailResponse })
  order(@Req() r: RequestWithId, @Param('orderId') value: unknown) {
    return this.service.detail(r, parse(id, value));
  }
  @Patch('delivery-map/geocode')
  @Contract('DDK-013', {
    admin: true,
    body: addressBody,
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  address(@Req() r: RequestWithId, @Body() b: unknown) {
    const { headerId, ...fields } = parse(addressBody, b);
    return this.service.patchHeader(r, 'DDK-013', headerId, fields, b as JsonValue);
  }
  @Patch('delivery-map/geocode-select')
  @Contract('DDK-014', {
    admin: true,
    body: addressBody,
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  selectedAddress(@Req() r: RequestWithId, @Body() b: unknown) {
    const { headerId, ...fields } = parse(addressBody, b);
    return this.service.patchHeader(r, 'DDK-014', headerId, fields, b as JsonValue);
  }
  @Patch('delivery-map/assignment')
  @Contract('DDK-015', {
    admin: true,
    body: assignmentBody,
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  assignment(@Req() r: RequestWithId, @Body() b: unknown) {
    const { headerId, senderId, departTime, ...fields } = parse(assignmentBody, b);
    return this.service.patchHeader(
      r,
      'DDK-015',
      headerId,
      {
        ...fields,
        sender: senderId,
        ...(departTime !== undefined ? { depart_time: departTime } : {}),
      },
      b as JsonValue
    );
  }
  @Patch('kitchen')
  @Contract('DDK-028', {
    admin: true,
    body: kitchenBody,
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  kitchenAssignment(@Req() r: RequestWithId, @Body() b: unknown) {
    const { headerId, senderId, idx } = parse(kitchenBody, b);
    return this.service.patchHeader(
      r,
      'DDK-028',
      headerId,
      { sender: senderId, idx },
      b as JsonValue
    );
  }
  @Patch('delivery')
  @Contract('DDK-017', {
    admin: true,
    body: deliveryBody,
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  updateDelivery(@Req() r: RequestWithId, @Body() b: unknown) {
    const {
      id: orderId,
      date: _date,
      orderTime,
      checklistIds,
      completeFlag,
      departTime,
      ...fields
    } = parse(deliveryBody, b);
    return this.service.patchHeader(
      r,
      'DDK-017',
      orderId,
      {
        ...fields,
        ...(completeFlag !== undefined ? { complete_flag: completeFlag } : {}),
        ...(departTime !== undefined ? { depart_time: departTime } : {}),
      },
      b as JsonValue,
      { orderTime, date: _date, checklistIds }
    );
  }
  @Put('order-audit')
  @Contract('DDK-039', {
    admin: true,
    body: auditBody,
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  updateAudit(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.audit(r, parse(auditBody, b));
  }
  @Patch('order-detail')
  @Contract('DDK-041', {
    admin: true,
    body: z.object({ id, officePaymentYn: z.boolean() }).strict(),
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  office(@Req() r: RequestWithId, @Body() b: unknown) {
    const value = parse(z.object({ id, officePaymentYn: z.boolean() }).strict(), b);
    return this.service.patchHeader(
      r,
      'DDK-041',
      value.id,
      { office_payment_yn: value.officePaymentYn ? 1 : 0 },
      b as JsonValue
    );
  }
  @Patch('order-lookup/:id/printed')
  @Contract('DDK-045', {
    admin: true,
    body: z.object({}).strict(),
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  printed(@Req() r: RequestWithId, @Param('id') value: unknown, @Body() b: unknown) {
    parse(z.object({}).strict(), b ?? {});
    return this.service.patchHeader(r, 'DDK-045', parse(id, value), { printed: 1 }, {});
  }
  @Get('monthly-status/notifications')
  @Contract('DDK-036', { admin: true, query: z.object({}).strict(), response: z.array(orderView) })
  notifications(@Req() r: RequestWithId, @Query() q: unknown) {
    parse(z.object({}).strict(), q);
    return this.service.notifications(r);
  }
  @Patch('monthly-status/notifications')
  @Contract('DDK-037', {
    admin: true,
    body: z.object({ orderId: id }).strict(),
    mutation: true,
    versioned: true,
    response: mutationSchema(idResult),
  })
  notificationDone(@Req() r: RequestWithId, @Body() b: unknown) {
    const value = parse(z.object({ orderId: id }).strict(), b);
    return this.service.patchHeader(
      r,
      'DDK-037',
      value.orderId,
      { notify_status: 2 },
      b as JsonValue
    );
  }
  @Get('delivery-contacts')
  @Contract('DDK-131', {
    query: z.object({ orderId: id }).strict(),
    response: z
      .object({
        sender: z
          .object({ id: z.number(), name: z.string().nullable(), phone: z.string().nullable() })
          .strict()
          .nullable(),
      })
      .strict(),
  })
  contacts(@Req() r: RequestWithId, @Query() q: unknown) {
    return this.service.contacts(r, parse(z.object({ orderId: id }).strict(), q));
  }
}
