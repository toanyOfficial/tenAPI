import { z } from 'zod';
import schema from '../../database/entities/schema.json';
export function viewSchema(table: string, fields: readonly string[]) {
  const source = schema.find((s) => s.tableName === table);
  if (!source) throw new Error('Unknown static view');
  const columns = source.columns as unknown as Record<string, { type: string; nullable: boolean }>;
  const shape: Record<string, z.ZodType> = {};
  for (const field of fields) {
    const column = columns[field];
    if (!column) throw new Error('Unknown static view field');
    let type: z.ZodType = ['bigint', 'decimal'].includes(column.type)
      ? z.string()
      : column.type === 'json'
        ? z.string()
        : ['tinyint', 'smallint', 'mediumint', 'int', 'double', 'float'].includes(column.type)
          ? z.number()
          : z.string();
    if (column.nullable) type = type.nullable();
    shape[field] = type;
  }
  return z.object(shape).strict();
}
export function pageSchema(row: z.ZodType) {
  return z
    .object({
      rows: z.array(row),
      page: z.number().int(),
      pageSize: z.number().int(),
      total: z.string(),
    })
    .strict();
}
export function mutationSchema(result: z.ZodType) {
  return z.object({ result, replayed: z.boolean(), operationId: z.string() }).strict();
}
export const itemFields = [
  'id',
  'name',
  'long_name',
  'main_dish',
  'price',
  'included_item_set',
  'item_type',
] as const;
export const itemView = viewSchema('dandorak_item', itemFields);
export const orderFields = [
  'id',
  'phone',
  'title',
  'address',
  'roadAddress',
  'detailedAddress',
  'latitude',
  'longitude',
  'remarks',
  'sender',
  'receiver',
  'depart_time',
  'product_count',
  'order_date',
  'idx',
  'complete_flag',
  'office_payment_yn',
  'printed',
  'cancel_yn',
  'province',
  'district',
  'receiver_phone',
  'channel_nickname',
  'notify_status',
  'notify_type',
  'pickup_ready_at',
  'pickup_schedule_type',
] as const;
export const orderView = viewSchema('dandorak_order_header', orderFields);
export const detailFields = [
  'id',
  'header_id',
  'item_id',
  'menu_name',
  'quantity',
  'unit_price',
] as const;
export const detailView = viewSchema('dandorak_order_detail', detailFields);
export const quoteFields = [
  'id',
  'order_header_id',
  'title',
  'client_name',
  'phone',
  'address',
  'total_amount',
  'discount_amount',
  'final_amount',
  'status',
  'split_group_no',
  'split_label',
  'memo',
  'is_edited',
  'first_edited_at',
  'last_edited_at',
] as const;
export const quoteView = viewSchema('dandorak_quote_header', quoteFields);
export const quoteLineFields = [
  'id',
  'quote_header_id',
  'sort_order',
  'menu_name',
  'quantity',
  'unit_price',
  'line_amount',
  'memo',
] as const;
export const quoteLineView = viewSchema('dandorak_quote_detail', quoteLineFields);
export const paymentFields = [
  'id',
  'order_id',
  'payment_method',
  'receipt_type',
  'requested_at',
  'completed_yn',
  'tax_completed_yn',
] as const;
export const paymentView = viewSchema('order_payment_request', paymentFields);
export const clientFields = [
  'id',
  'phone',
  'title',
  'manager_name',
  'manager_phone',
  'address',
  'roadAddress',
  'detailedAdress',
  'item_set',
  'category_set',
  'latitude',
  'longitude',
  'delivery_qty',
  'pickup_qty',
  'minimun_order',
  'remarks',
  'type_qty_limit_yn',
  'tax_invoice_settle_type',
  'payment_settle_type',
  'payment_method',
] as const;
export const clientView = viewSchema('dandorak_client', clientFields);
