import {
  Body,
  ConflictException,
  Controller,
  Injectable,
  Param,
  Patch,
  Post,
  Req,
  UnprocessableEntityException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import { RequestWithId } from '../../common/http';
import { JsonValue } from '../domain/idempotency';
import { calculateStandardCharges } from '../domain/service-charges';
import { calculateIntegerQuote } from '../domain/quotes';
import { paymentCreate, paymentStorage } from './payments';
import { Contract } from './contract';
import { BusinessCommands } from './commands';
import { BusinessRepository, Row } from './repository';
import { CatalogRepository, phoneDigits } from './catalog.repository';
import { AvailabilityRepository, orderSlot } from './availability.repository';
import {
  actor,
  dateTime,
  id,
  intRange,
  match,
  money,
  owner,
  sqlTime,
  parse,
  version,
  z,
} from './validation';
import { mutationSchema } from './views';
const item = z
  .object({
    itemId: id,
    menuName: z.string().max(48).optional(),
    quantity: z.number().int().min(1).max(32767),
  })
  .strict();
export const orderInput = z
  .object({
    orderDateTime: dateTime,
    phone: z.string().min(1).max(32),
    title: z.string().max(100).nullable().optional(),
    address: z.string().max(128).nullable().optional(),
    roadAddress: z.string().max(128).nullable().optional(),
    detailedAddress: z.string().max(255).nullable().optional(),
    province: z.string().max(50).nullable().optional(),
    district: z.string().max(50).nullable().optional(),
    receiverPhone: z.string().max(30).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    remarks: z.string().max(5000).nullable().optional(),
    checklistIds: z.array(z.number().int().min(1).max(4294967295)).max(100).optional(),
    fulfillmentMethod: z.enum(['DELIVERY', 'STORE_PICKUP']).optional(),
    pickupRequired: z.boolean().optional(),
    pickupFeeWaived: z.boolean().optional(),
    serviceChargeMode: z.enum(['AUTO', 'MANUAL', 'PRESERVE']).optional(),
    channelNickname: z.string().max(20).nullable().optional(),
    pickupReadyAt: dateTime.nullable().optional(),
    pickupScheduleType: z.enum(['timed', 'next_morning']).nullable().optional(),
    paymentRequest: paymentCreate.omit({ orderId: true }).nullable().optional(),
    marketingResults: z
      .array(
        z
          .object({
            qId: z.string().min(1).max(50),
            aId: z.string().min(1).max(50),
            comment: z.string().max(4000).nullable().optional(),
          })
          .strict()
      )
      .max(100)
      .optional(),
    items: z.array(item).min(1).max(100),
  })
  .strict();
const patchInput = orderInput.partial();
const previewInput = z.union([orderInput, z.object({ orderId: id, changes: patchInput }).strict()]);
type Input = z.infer<typeof orderInput>;
type Snapshot = Awaited<ReturnType<BusinessRepository['order']>>;
function metadata(raw: unknown): Record<string, JsonValue> {
  if (raw === null) return {};
  try {
    const v = JSON.parse(String(raw));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : { remarks: String(raw) };
  } catch {
    return { remarks: String(raw) };
  }
}
export function utcOrderTime(value: string): string {
  const normalized = /[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : value + '+09:00';
  const d = new Date(normalized);
  if (!Number.isFinite(d.getTime())) throw new UnprocessableEntityException();
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
function kstDate(utc: string) {
  return new Date(new Date(utc.replace(' ', 'T') + 'Z').getTime() + 9 * 3600000)
    .toISOString()
    .slice(0, 10);
}
const mutationResult = z
  .object({
    id: z.string(),
    version: z.string(),
    totalAmount: z.string(),
    notification: z
      .object({
        eventId: z.string(),
        type: z.enum(['ORDER_ACCEPTED', 'ORDER_UPDATED', 'ORDER_CANCELLED', 'ORDER_RESTORED']),
        orderId: z.string(),
        phone: z.string(),
        orderDateTime: z.string(),
      })
      .strict()
      .nullable(),
  })
  .strict();
const previewResponse = z
  .object({
    items: z.array(
      z
        .object({
          itemId: z.string(),
          name: z.string(),
          quantity: z.number(),
          unitPrice: z.string(),
          amount: z.string(),
        })
        .strict()
    ),
    totalAmount: z.string(),
    serviceAmount: z.string(),
    productQuantity: z.number(),
  })
  .strict();
@Injectable()
export class OrderWorkflowService {
  constructor(
    private readonly repo: BusinessRepository,
    private readonly catalog: CatalogRepository,
    private readonly availability: AvailabilityRepository,
    private readonly commands: BusinessCommands
  ) {}
  fromSnapshot(snapshot: Snapshot): Input {
    const h = snapshot.header,
      m = metadata(h.remarks);
    return {
      orderDateTime: String(h.order_date).replace(' ', 'T') + 'Z',
      phone: String(h.phone),
      title: h.title ?? null,
      address: h.address ?? null,
      roadAddress: h.roadAddress ?? null,
      detailedAddress: h.detailedAddress ?? null,
      province: h.province ?? null,
      district: h.district ?? null,
      receiverPhone: h.receiver_phone ?? null,
      latitude: h.latitude ?? null,
      longitude: h.longitude ?? null,
      remarks:
        typeof m.remarks === 'string'
          ? m.remarks
          : typeof h.remarks === 'string' && !h.remarks.startsWith('{')
            ? h.remarks
            : null,
      checklistIds: Array.isArray(m.checklist) ? m.checklist.map(Number) : [],
      fulfillmentMethod: m.fulfillmentMethod === 'STORE_PICKUP' ? 'STORE_PICKUP' : 'DELIVERY',
      pickupRequired:
        typeof m.pickupRequired === 'boolean'
          ? m.pickupRequired
          : Array.isArray(m.checklist) && m.checklist.map(String).includes('3'),
      pickupFeeWaived: m.pickupFeeWaived === true,
      pickupScheduleType: h.pickup_schedule_type ?? null,
      pickupReadyAt: h.pickup_ready_at
        ? String(h.pickup_ready_at).replace(' ', 'T') + '+09:00'
        : null,
      items: snapshot.details.map((d) => ({
        itemId: String(d.item_id),
        quantity: Number(d.quantity),
        menuName: String(d.menu_name ?? ''),
      })),
    };
  }
  async calculate(
    r: RequestWithId,
    b: Input,
    session?: import('../../database/mysql').SqlSession,
    previous?: Snapshot
  ) {
    const principal = actor(r);
    owner(r, b.phone);
    if ((b.latitude === null) !== (b.longitude === null)) throw new UnprocessableEntityException();
    const checklists = [...new Set(b.checklistIds ?? [])];
    let pickup = b.pickupRequired ?? checklists.includes(3);
    if (
      b.pickupRequired !== undefined &&
      b.checklistIds !== undefined &&
      b.pickupRequired !== checklists.includes(3)
    )
      throw new UnprocessableEntityException();
    if (pickup && !checklists.includes(3)) checklists.push(3);
    if ((await this.catalog.checklist(checklists, session)).length !== checklists.length)
      throw new UnprocessableEntityException();
    const oldMeta = previous ? metadata(previous.header.remarks) : {};
    if (b.pickupFeeWaived && principal.user.role !== 'ADMIN' && oldMeta.pickupFeeWaived !== true)
      throw new ForbiddenException();
    if (b.serviceChargeMode === 'MANUAL' && principal.user.role !== 'ADMIN')
      throw new ForbiddenException();
    if (new Set(b.items.map((i) => i.itemId)).size !== b.items.length)
      throw new UnprocessableEntityException();
    const nonService = b.items.filter((i) => i.itemId !== '119' && i.itemId !== '91');
    if (!nonService.length) throw new UnprocessableEntityException();
    const allIds = [...new Set([...b.items.map((i) => i.itemId), '119', '91'])];
    const current = await this.catalog.items(allIds, session);
    if (current.length !== allIds.length) throw new UnprocessableEntityException();
    const byId = new Map(current.map((i) => [String(i.id), i]));
    if (principal.user.role !== 'ADMIN') {
      const allowed = new Set(
        (await this.catalog.layout(b.phone, session)).map((i) => String(i.itemId))
      );
      if (nonService.some((i) => !allowed.has(i.itemId))) throw new ForbiddenException();
    }
    const oldLines = new Map(previous?.details.map((d) => [String(d.item_id), d]));
    const priced = nonService.map((i) => {
      const old = oldLines.get(i.itemId),
        now = byId.get(i.itemId)!;
      const price = old ? old.unit_price : now.price;
      if (price === null) throw new UnprocessableEntityException();
      intRange(String(price), 0n, 8388607n);
      return {
        itemId: i.itemId,
        name: String(old?.menu_name ?? now.name),
        quantity: i.quantity,
        unitPrice: String(price),
        amount: (BigInt(i.quantity) * BigInt(String(price))).toString(),
      };
    });
    const productQuantity = nonService.reduce(
      (sum, i) => sum + (byId.get(i.itemId)?.item_type === 'PRODUCT' ? i.quantity : 0),
      0
    );
    if (productQuantity > 32767) throw new UnprocessableEntityException();
    const client = await this.catalog.client(b.phone, session);
    const basis = (input: Input) =>
      version({
        phone: phoneDigits(input.phone),
        address: input.roadAddress ?? input.address ?? '',
        detail: input.detailedAddress ?? '',
        province: input.province ?? '',
        district: input.district ?? '',
        method: input.fulfillmentMethod ?? 'DELIVERY',
        pickup: input.pickupRequired ?? (input.checklistIds ?? []).includes(3),
        waived: input.pickupFeeWaived ?? false,
        items: input.items
          .filter((i) => !['119', '91'].includes(i.itemId))
          .map((i) => [i.itemId, i.quantity])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      });
    const unchanged =
      previous && basis(this.fromSnapshot(previous)) === basis({ ...b, pickupRequired: pickup });
    if (b.serviceChargeMode === 'PRESERVE' && !unchanged) throw new ConflictException();
    let lines: Array<{
      itemId: string;
      name: string;
      quantity: number;
      unitPrice: string;
      amount: string;
    }> = [];
    let deliveryFee = '0';
    const preserve =
      previous &&
      b.serviceChargeMode !== 'AUTO' &&
      b.serviceChargeMode !== 'MANUAL' &&
      (unchanged || oldMeta.serviceChargesManual === true);
    if (preserve) {
      lines = previous.details
        .filter((d) => ['119', '91'].includes(String(d.item_id)))
        .map((d) => {
          if (d.unit_price === null) throw new UnprocessableEntityException();
          return {
            itemId: String(d.item_id),
            name: String(d.menu_name ?? byId.get(String(d.item_id))!.name),
            quantity: Number(d.quantity),
            unitPrice: String(d.unit_price),
            amount: (BigInt(String(d.quantity)) * BigInt(String(d.unit_price))).toString(),
          };
        });
      deliveryFee = String(oldMeta.deliveryFee ?? '0');
    } else {
      const prices = {
        delivery: String(
          b.serviceChargeMode === 'AUTO' || !previous
            ? byId.get('119')!.price
            : (oldLines.get('119')?.unit_price ?? byId.get('119')!.price)
        ),
        pickup: String(
          b.serviceChargeMode === 'AUTO' || !previous
            ? byId.get('91')!.price
            : (oldLines.get('91')?.unit_price ?? byId.get('91')!.price)
        ),
      };
      if (b.serviceChargeMode === 'MANUAL') {
        lines = b.items
          .filter((i) => ['119', '91'].includes(i.itemId))
          .map((i) => {
            const price = i.itemId === '119' ? prices.delivery : prices.pickup;
            return {
              itemId: i.itemId,
              name: String(byId.get(i.itemId)!.name),
              quantity: i.quantity,
              unitPrice: price,
              amount: (BigInt(i.quantity) * BigInt(price)).toString(),
            };
          });
        if ((!pickup || b.pickupFeeWaived) && lines.some((i) => i.itemId === '91'))
          throw new UnprocessableEntityException();
        deliveryFee = lines
          .filter((i) => i.itemId === '119')
          .reduce((n, i) => n + BigInt(i.amount), 0n)
          .toString();
      } else if (client) {
        const d =
          (b.fulfillmentMethod === 'STORE_PICKUP' ? 0 : Number(client.delivery_qty ?? 0)) +
          (pickup && !b.pickupFeeWaived ? Number(client.pickup_qty ?? 0) : 0);
        if (d < 0 || d > 32767) throw new UnprocessableEntityException();
        if (d)
          lines = [
            {
              itemId: '119',
              name: String(byId.get('119')!.name),
              quantity: d,
              unitPrice: prices.delivery,
              amount: (BigInt(d) * BigInt(prices.delivery)).toString(),
            },
          ];
        deliveryFee = lines[0]?.amount ?? '0';
      } else {
        if (
          b.fulfillmentMethod !== 'STORE_PICKUP' &&
          (!b.province || !b.district || !(b.roadAddress || b.address))
        )
          throw new UnprocessableEntityException();
        const policy =
          b.fulfillmentMethod === 'STORE_PICKUP'
            ? undefined
            : await this.catalog.district(b.province!, b.district!, session);
        deliveryFee = String(policy?.delivery_fee ?? '0');
        const plan = calculateStandardCharges({
          baseDeliveryFee: deliveryFee,
          deliveryUnitPrice: prices.delivery,
          pickupUnitPrice: prices.pickup,
          pickupRequired: pickup,
          pickupFeeWaived: b.pickupFeeWaived ?? false,
          items: nonService.map((i) => ({
            type: byId.get(i.itemId)!.item_type,
            quantity: String(i.quantity),
          })),
        });
        lines = plan.lines
          .filter((i) => i.quantity !== '0')
          .map((i) => ({
            itemId: i.itemId,
            name: String(byId.get(i.itemId)!.name),
            quantity: Number(i.quantity),
            unitPrice: i.unitPrice,
            amount: i.amount,
          }));
      }
    }
    for (const line of lines) {
      if (line.quantity < 0 || line.quantity > 32767) throw new UnprocessableEntityException();
      intRange(line.unitPrice, 0n, 8388607n);
    }
    const items = [...priced, ...lines];
    const total = items.reduce((n, i) => n + BigInt(i.amount), 0n);
    intRange(total.toString(), 0n, 2147483647n);
    const slot = orderSlot(utcOrderTime(b.orderDateTime));
    if (
      principal.user.role === 'CUSTOMER' &&
      !client &&
      b.fulfillmentMethod !== 'STORE_PICKUP' &&
      b.province &&
      b.district
    ) {
      const policy = await this.catalog.district(b.province, b.district, session);
      let minimum = BigInt(String(policy.minimum_order_amount));
      if (slot) {
        const available = await this.availability.read(slot.date, slot.bucket, session);
        if (available.status === 'closed') throw new UnprocessableEntityException();
        if (available.status === 'busy') minimum = (minimum * 15n + 9n) / 10n;
      }
      minimum = ((minimum + 999n) / 1000n) * 1000n;
      if (priced.reduce((n, i) => n + BigInt(i.amount), 0n) < minimum)
        throw new UnprocessableEntityException();
    }
    return {
      items,
      totalAmount: total.toString(),
      serviceAmount: lines.reduce((n, i) => n + BigInt(i.amount), 0n).toString(),
      productQuantity,
      metadata: {
        ...oldMeta,
        remarks: b.remarks ?? '',
        checklist: checklists.map(String),
        fulfillmentMethod: b.fulfillmentMethod ?? 'DELIVERY',
        deliveryFee,
        pickupRequired: pickup,
        pickupFee: lines
          .filter((i) => i.itemId === '91')
          .reduce((n, i) => n + BigInt(i.amount), 0n)
          .toString(),
        pickupFeeWaived: b.pickupFeeWaived ?? false,
        serviceChargesManual:
          b.serviceChargeMode === 'MANUAL' || (preserve && oldMeta.serviceChargesManual === true),
      },
    };
  }
  async preview(r: RequestWithId, b: z.infer<typeof previewInput>) {
    const plan = await this.repo.db.session(async (s) => {
      if ('orderId' in b) {
        const previous = await this.repo.order(b.orderId, s);
        owner(r, previous.header.phone);
        const merged = parse(orderInput, { ...this.fromSnapshot(previous), ...b.changes });
        return this.calculate(r, merged, s, previous);
      }
      return this.calculate(r, b, s);
    });
    return {
      items: plan.items,
      totalAmount: plan.totalAmount,
      serviceAmount: plan.serviceAmount,
      productQuantity: plan.productQuantity,
    };
  }
  async save(r: RequestWithId, raw: Input | z.infer<typeof patchInput>, key?: string) {
    const action = key ? 'DDK-065' : 'DDK-064';
    if (key) owner(r, (await this.repo.header(key)).phone);
    else owner(r, (raw as Input).phone);
    return this.commands.execute(
      r,
      action,
      key ? 'orders/' + key : 'orders/new',
      raw as JsonValue,
      async () => {
        if (key) owner(r, (await this.repo.header(key)).phone);
        else owner(r, (raw as Input).phone);
      },
      async (tx) => {
        const before = key ? await this.repo.order(key, tx.sql, true) : undefined;
        if (before) {
          owner(r, before.header.phone);
          match(r, [before.header, before.details, before.quotes, before.payments]);
          if (Number(before.header.cancel_yn) !== 0) throw new ConflictException();
        }
        const input = parse(orderInput, before ? { ...this.fromSnapshot(before), ...raw } : raw);
        owner(r, input.phone);
        const oldSlot = before ? orderSlot(String(before.header.order_date)) : null,
          newSlot = orderSlot(utcOrderTime(input.orderDateTime));
        await this.availability.lockSlots(
          [...(oldSlot ? [oldSlot] : []), ...(newSlot ? [newSlot] : [])],
          tx.sql
        );
        const plan = await this.calculate(r, input, tx.sql, before);
        const audit =
          'api:' +
          createHash('sha256')
            .update(actor(r).service.id + '|' + actor(r).user.subject)
            .digest('hex')
            .slice(0, 46);
        const h: Record<string, string | number | null> = {
          phone: phoneDigits(input.phone),
          title: input.title ?? null,
          address: input.address ?? null,
          roadAddress: input.roadAddress ?? null,
          detailedAddress: input.detailedAddress ?? null,
          province: input.province ?? null,
          district: input.district ?? null,
          receiver_phone: input.receiverPhone ?? null,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          remarks: JSON.stringify(plan.metadata),
          product_count: plan.productQuantity,
          order_date: utcOrderTime(input.orderDateTime),
          channel_nickname: input.channelNickname ?? null,
          updated_by: audit,
        };
        // Pickup scheduling data is accepted only with the pickup checklist; no invented time or location.
        if (input.pickupScheduleType) {
          if (!(plan.metadata.checklist as string[]).includes('3'))
            throw new UnprocessableEntityException();
          if (input.pickupScheduleType === 'timed' && !input.pickupReadyAt)
            throw new UnprocessableEntityException();
        }
        if (input.pickupScheduleType !== undefined)
          h.pickup_schedule_type = input.pickupScheduleType;
        if (
          (input.pickupReadyAt && !input.pickupScheduleType) ||
          (input.pickupScheduleType === 'next_morning' && input.pickupReadyAt)
        )
          throw new UnprocessableEntityException();
        if (input.pickupReadyAt !== undefined)
          h.pickup_ready_at = input.pickupReadyAt ? sqlTime(input.pickupReadyAt) : null;
        const today = kstDate(new Date().toISOString().slice(0, 19).replace('T', ' ')),
          target = kstDate(String(h.order_date));
        const tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86400000)
          .toISOString()
          .slice(0, 10);
        if (target === today || target === tomorrow) {
          h.notify_status = 1;
          h.notify_type = key ? 2 : 1;
        }
        let orderId: string;
        if (key) {
          orderId = key;
          await this.repo.update('dandorak_order_header', 'id', key, h, tx.sql);
        } else
          orderId = await this.repo.insert(
            'dandorak_order_header',
            { ...h, created_by: audit },
            tx.sql
          );
        const existingLines = new Map(before?.details.map((d) => [String(d.item_id), d]));
        if (before && existingLines.size !== before.details.length) throw new ConflictException();
        for (const line of plan.items) {
          const fields = {
            header_id: orderId,
            item_id: line.itemId,
            menu_name: line.name,
            quantity: line.quantity,
            unit_price: line.unitPrice,
          };
          const existing = existingLines.get(line.itemId);
          if (existing)
            await this.repo.update(
              'dandorak_order_detail',
              'id',
              String(existing.id),
              fields,
              tx.sql
            );
          else await this.repo.insert('dandorak_order_detail', fields, tx.sql);
        }
        if (before)
          for (const old of before.details)
            if (!plan.items.some((i) => i.itemId === String(old.item_id)))
              await this.repo.rows(
                'DELETE FROM dandorak_order_detail WHERE id=? AND header_id=?',
                [old.id, orderId],
                tx.sql
              );
        if (
          !before ||
          before.quotes.length === 0 ||
          (before.quotes.length === 1 &&
            before.quotes[0]!.status === 'initial' &&
            Number(before.quotes[0]!.is_edited) === 0 &&
            Number(before.quotes[0]!.split_group_no ?? 1) === 1 &&
            before.quotes[0]!.split_label === null)
        ) {
          let quoteId: string;
          if (before?.quotes[0]) {
            if (
              (
                await this.repo.rows(
                  'SELECT id FROM dandorak_payment_order_map WHERE quote_id=?',
                  [before.quotes[0].id],
                  tx.sql
                )
              ).length
            )
              throw new ConflictException();
            quoteId = String(before.quotes[0].id);
            const discount = String(before.quotes[0]!.discount_amount);
            const totals = calculateIntegerQuote(
              plan.items.map((i) => ({ quantity: String(i.quantity), unitPrice: i.unitPrice })),
              discount
            );
            await this.repo.update(
              'dandorak_quote_header',
              'id',
              quoteId,
              { total_amount: totals.totalAmount, final_amount: totals.finalAmount },
              tx.sql
            );
            await this.repo.rows(
              'DELETE FROM dandorak_quote_detail WHERE quote_header_id=?',
              [quoteId],
              tx.sql
            );
          } else
            quoteId = await this.repo.insert(
              'dandorak_quote_header',
              {
                order_header_id: orderId,
                title: input.title ?? null,
                client_name: input.title ?? null,
                phone: input.phone,
                address: input.roadAddress ?? input.address ?? null,
                total_amount: plan.totalAmount,
                discount_amount: '0',
                final_amount: plan.totalAmount,
                split_group_no: 1,
              },
              tx.sql
            );
          for (let i = 0; i < plan.items.length; i++) {
            const line = plan.items[i]!;
            await this.repo.insert(
              'dandorak_quote_detail',
              {
                quote_header_id: quoteId,
                sort_order: i + 1,
                menu_name: line.name,
                quantity: line.quantity,
                unit_price: line.unitPrice,
                line_amount: line.amount,
              },
              tx.sql
            );
          }
        }
        if (
          !before ||
          before.payments.length === 0 ||
          (raw.paymentRequest !== undefined && raw.paymentRequest !== null)
        ) {
          const payment = input.paymentRequest ?? {
            paymentMethod: 'BANK_TRANSFER',
            receiptType: 'NONE',
          };
          const existing = await this.repo.rows(
            'SELECT id FROM order_payment_request WHERE order_id=? ORDER BY id',
            [orderId],
            tx.sql
          );
          // Ordinary edits never replace or delete multiple payment requests.
          if (existing.length < 2) {
            const stored = existing[0]
              ? await this.repo.one(
                  'SELECT * FROM order_payment_request WHERE id=?',
                  [existing[0].id],
                  tx.sql
                )
              : undefined;
            const p = paymentStorage({ ...payment, orderId }, stored);
            if (existing[0])
              await this.repo.update(
                'order_payment_request',
                'id',
                String(existing[0].id),
                p,
                tx.sql
              );
            else await this.repo.insert('order_payment_request', p, tx.sql);
          }
        }
        if (raw.marketingResults !== undefined) {
          if (before)
            await this.repo.rows(
              'DELETE FROM marketing_result WHERE order_id=?',
              [orderId],
              tx.sql
            );
        }
        if (raw.marketingResults)
          for (const answer of raw.marketingResults) {
            await this.repo.one(
              'SELECT id FROM marketing_master WHERE q_id=? AND a_id=? LIMIT 1',
              [answer.qId, answer.aId],
              tx.sql
            );
            await this.repo.insert(
              'marketing_result',
              {
                order_id: orderId,
                q_id: answer.qId,
                a_id: answer.aId,
                comment: answer.comment ?? null,
              },
              tx.sql
            );
          }
        for (const slot of [
          ...new Map(
            [oldSlot, newSlot]
              .filter((x): x is NonNullable<typeof x> => x !== null)
              .map((x) => [x.date + '|' + x.bucket, x])
          ).values(),
        ])
          await this.availability.refresh(slot, tx.sql);
        const after = await this.repo.order(orderId, tx.sql);
        return {
          id: orderId,
          version: after.version,
          totalAmount: plan.totalAmount,
          notification: {
            eventId: action + ':' + orderId + ':' + after.version,
            type: key ? 'ORDER_UPDATED' : 'ORDER_ACCEPTED',
            orderId,
            phone: phoneDigits(input.phone),
            orderDateTime: String(h.order_date).replace(' ', 'T') + 'Z',
          },
        };
      }
    );
  }
  async cancellation(r: RequestWithId, key: string, restore: boolean) {
    if (restore && actor(r).user.role !== 'ADMIN') throw new ForbiddenException();
    return this.commands.execute(
      r,
      restore ? 'DDK-132' : 'DDK-047',
      'orders/' + key,
      { restore },
      async () => {
        owner(r, (await this.repo.header(key)).phone);
      },
      async (tx) => {
        const before = await this.repo.order(key, tx.sql, true);
        owner(r, before.header.phone);
        match(r, [before.header, before.details, before.quotes, before.payments]);
        const slot = orderSlot(String(before.header.order_date));
        if (slot) await this.availability.lockSlots([slot], tx.sql);
        const changed = Number(before.header.cancel_yn) !== (restore ? 0 : 1);
        if (changed) {
          await this.repo.update(
            'dandorak_order_header',
            'id',
            key,
            { cancel_yn: restore ? 0 : 1, notify_status: 1, notify_type: restore ? 2 : 3 },
            tx.sql
          );
          if (slot) await this.availability.refresh(slot, tx.sql);
        }
        const after = await this.repo.order(key, tx.sql);
        const total = before.details
          .reduce((n, d) => n + BigInt(String(d.quantity)) * BigInt(String(d.unit_price ?? 0)), 0n)
          .toString();
        return {
          id: key,
          version: after.version,
          totalAmount: total,
          notification: changed
            ? {
                eventId: (restore ? 'RESTORE' : 'CANCEL') + ':' + key + ':' + after.version,
                type: restore ? 'ORDER_RESTORED' : 'ORDER_CANCELLED',
                orderId: key,
                phone: String(before.header.phone),
                orderDateTime: String(before.header.order_date).replace(' ', 'T') + 'Z',
              }
            : null,
        };
      }
    );
  }
}
@ApiTags('dandorak-order-writes')
@Controller('dandorak/orders')
export class OrderWorkflowController {
  constructor(private readonly service: OrderWorkflowService) {}
  @Post('preview')
  @Contract('DDK-127', { body: previewInput, response: previewResponse })
  preview(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.preview(r, parse(previewInput, b));
  }
  @Post()
  @Contract('DDK-064', {
    body: orderInput,
    mutation: true,
    response: mutationSchema(mutationResult),
  })
  create(@Req() r: RequestWithId, @Body() b: unknown) {
    return this.service.save(r, parse(orderInput, b));
  }
  @Patch(':orderId')
  @Contract('DDK-065', {
    body: patchInput,
    mutation: true,
    versioned: true,
    response: mutationSchema(mutationResult),
  })
  update(@Req() r: RequestWithId, @Param('orderId') key: unknown, @Body() b: unknown) {
    return this.service.save(r, parse(patchInput, b), parse(id, key));
  }
  @Post(':orderId/cancel')
  @Contract('DDK-047', {
    body: z.object({}).strict(),
    mutation: true,
    versioned: true,
    response: mutationSchema(mutationResult),
  })
  cancel(@Req() r: RequestWithId, @Param('orderId') key: unknown, @Body() b: unknown) {
    parse(z.object({}).strict(), b ?? {});
    return this.service.cancellation(r, parse(id, key), false);
  }
  @Post(':orderId/restore')
  @Contract('DDK-132', {
    admin: true,
    body: z.object({}).strict(),
    mutation: true,
    versioned: true,
    response: mutationSchema(mutationResult),
  })
  restore(@Req() r: RequestWithId, @Param('orderId') key: unknown, @Body() b: unknown) {
    parse(z.object({}).strict(), b ?? {});
    return this.service.cancellation(r, parse(id, key), true);
  }
}
