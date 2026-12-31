import {
  mysqlTable,
  datetime,
  varchar,
  int,
  text,
  tinyint,
  decimal,
  mysqlEnum,
  smallint,
  json,
  bigint
} from 'drizzle-orm/mysql-core';

const dandorakOrderHeader = mysqlTable('dandorak_order_header', {
  id: int('id').autoincrement().notNull(),
  idx: int('idx'),
  orderDate: datetime('order_date').notNull(),
  pickupReadyAt: datetime('pickup_ready_at', { mode: 'string' }),
  pickupScheduleType: mysqlEnum('pickup_schedule_type', ['timed', 'next_morning']),
  completeFlag: varchar('complete_flag', { length: 10 }),
  printed: int('printed'),
  productCount: int('product_count'),
  departTime: varchar('depart_time', { length: 10 }),
  phone: varchar('phone', { length: 20 }).notNull(),
  title: varchar('title', { length: 255 }),
  roadaddress: varchar('roadAddress', { length: 255 }),
  address: varchar('address', { length: 255 }),
  detailedaddress: varchar('detailedAddress', { length: 255 }),
  province: varchar('province', { length: 50 }),
  district: varchar('district', { length: 50 }),
  receiverPhone: varchar('receiver_phone', { length: 30 }),
  latitude: decimal('latitude', { precision: 10, scale: 6 }),
  longitude: decimal('longitude', { precision: 10, scale: 6 }),
  receiver: varchar('receiver', { length: 255 }),
  remarks: text('remarks'),
  sender: tinyint('sender'),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at'),
  lastModifiedAt: datetime('last_modified_at'),
  createdBy: varchar('created_by', { length: 50 }),
  updatedBy: varchar('updated_by', { length: 50 }),
  cancelYn: int('cancel_yn').notNull().default(0),
  officePaymentYn: int('office_payment_yn').notNull().default(0),
  channelNickname: varchar('channel_nickname', { length: 20 }),
  notifyStatus: tinyint('notify_status', { unsigned: true }).notNull().default(0),
  notifyType: tinyint('notify_type', { unsigned: true }).notNull().default(0)
});
const dandorakSender = mysqlTable('dandorak_sender', {
  id: int('id').notNull(),
  name: varchar('name', { length: 50 }).notNull(),
  phone: varchar('phone', { length: 20 }).notNull(),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakOrderDetail = mysqlTable('dandorak_order_detail', {
  id: int('id').autoincrement().notNull(),
  headerId: int('header_id').notNull(),
  itemId: int('item_id').notNull(),
  menuName: varchar('menu_name', { length: 255 }),
  unitPrice: int('unit_price', { unsigned: true }),
  quantity: smallint('quantity').default(1),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakItem = mysqlTable('dandorak_item', {
  id: int('id').notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  longName: varchar('long_name', { length: 255 }),
  mainDish: varchar('main_dish', { length: 40 }).notNull(),
  price: int('price').notNull(),
  itemType: varchar('item_type', { length: 16 }).notNull().default('PRODUCT'),
  includedItemSet: json('included_item_set').$type(),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakItemPosition = mysqlTable('dandorak_item_position', {
  id: bigint('id', { mode: 'number' }).autoincrement().notNull(),
  seq: tinyint('seq').notNull(),
  categoryId: smallint('category_id'),
  itemId: int('item_id'),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakCategory = mysqlTable('dandorak_category', {
  id: int('id').notNull(),
  name: varchar('name', { length: 100 }),
  comparativeQuoteName: varchar('comparative_quote_name', { length: 25 }),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakChecklist = mysqlTable('dandorak_checklist', {
  id: int('id').notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakClient = mysqlTable('dandorak_client', {
  id: int('id').notNull(),
  phone: varchar('phone', { length: 32 }).notNull(),
  title: varchar('title', { length: 16 }).notNull(),
  managerName: varchar('manager_name', { length: 5 }),
  managerPhone: varchar('manager_phone', { length: 32 }),
  address: varchar('address', { length: 128 }),
  roadAddress: varchar('roadAddress', { length: 128 }),
  detailedAddress: varchar('detailedAdress', { length: 128 }),
  latitude: decimal('latitude', { precision: 10, scale: 6 }),
  longitude: decimal('longitude', { precision: 10, scale: 6 }),
  deliveryQty: int('delivery_qty'),
  pickupQty: int('pickup_qty'),
  typeQtyLimitYn: tinyint('type_qty_limit_yn').default(1),
  taxInvoiceSettleType: tinyint('tax_invoice_settle_type', { unsigned: true }).notNull().default(1),
  paymentSettleType: tinyint('payment_settle_type', { unsigned: true }).notNull().default(1),
  paymentMethod: mysqlEnum('payment_method', [
    'CARD_ONLINE',
    'CARD_ONSITE',
    'CASH',
    'BANK_TRANSFER',
    'MIXED',
    'OTHER'
  ])
    .notNull()
    .default('BANK_TRANSFER'),
  remarks: varchar('remarks', { length: 255 }),
  itemSet: text('item_set'),
  categorySet: text('category_set'),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakItemClient = mysqlTable('dandorak_item_client', {
  id: int('id').notNull(),
  nameItemClient: varchar('name_item_client', { length: 8 }).notNull(),
  itemIdDandorak: int('id_item_dandorak').notNull(),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakQuoteHeader = mysqlTable('dandorak_quote_header', {
  id: int('id').autoincrement().notNull(),
  orderHeaderId: int('order_header_id').notNull(),
  title: varchar('title', { length: 100 }),
  clientName: varchar('client_name', { length: 100 }),
  phone: varchar('phone', { length: 32 }),
  address: varchar('address', { length: 255 }),
  totalAmount: int('total_amount').notNull().default(0),
  discountAmount: int('discount_amount').notNull().default(0),
  finalAmount: int('final_amount').notNull().default(0),
  isEdited: int('is_edited').notNull().default(0),
  firstEditedAt: datetime('first_edited_at'),
  lastEditedAt: datetime('last_edited_at'),
  splitGroupNo: int('split_group_no'),
  splitLabel: varchar('split_label', { length: 100 }),
  memo: text('memo'),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
const dandorakQuoteDetail = mysqlTable('dandorak_quote_detail', {
  id: int('id').autoincrement().notNull(),
  quoteHeaderId: int('quote_header_id').notNull(),
  sortOrder: smallint('sort_order').notNull().default(0),
  menuName: varchar('menu_name', { length: 100 }).notNull(),
  quantity: int('quantity').notNull().default(1),
  unitPrice: int('unit_price').notNull().default(0),
  lineAmount: int('line_amount').notNull().default(0),
  memo: varchar('memo', { length: 255 }),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
mysqlTable('dandorak_payment', {
  id: int('id').autoincrement().notNull(),
  approvalNo: varchar('approval_no', { length: 100 }).notNull(),
  paymentMethod: varchar('payment_method', { length: 30 }).notNull(),
  amount: int('amount').notNull().default(0),
  status: varchar('status', { length: 20 }).default('READY'),
  paidAt: datetime('paid_at'),
  memo: text('memo'),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});
mysqlTable('dandorak_payment_order_map', {
  id: int('id').autoincrement().notNull(),
  paymentId: int('payment_id').notNull(),
  orderHeaderId: int('order_header_id').notNull(),
  createdAt: datetime('created_at'),
  updatedAt: datetime('updated_at')
});

export {
  dandorakCategory,
  dandorakChecklist,
  dandorakClient,
  dandorakItem,
  dandorakItemClient,
  dandorakItemPosition,
  dandorakOrderDetail,
  dandorakOrderHeader,
  dandorakQuoteDetail,
  dandorakQuoteHeader,
  dandorakSender
};
