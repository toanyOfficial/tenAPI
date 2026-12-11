import 'reflect-metadata';
import ExcelJS from 'exceljs';
import { JobClock } from '../../src/dandorak/api/jobs';
import {
  MysqlCommandStore,
  operationStorageKey,
  operationOwner,
} from '../../src/database/mysql-command-store';
import { IdempotentCommands, canonicalJson } from '../../src/dandorak/domain/idempotency';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, rm, readdir } from 'node:fs/promises';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createConnection } from 'mysql2/promise';
import { Test } from '@nestjs/testing';
import supertest, { Test as HttpTest } from 'supertest';
import { AppModule } from '../../src/app.module';
import { MysqlDatabase } from '../../src/database/mysql';
import { databaseSettings } from '../../src/config/database-config';
import { configureApp, openApi } from '../../src/application';
import { implementedContracts } from '../../src/dandorak/api/contract';
import { specification } from '../../src/dandorak/spec/catalog';
async function caller(role='ADMIN', phone='01011112222', client='test-ops'):Promise<Record<string,string>> {
  return {'X-Internal-Client':client,'X-Actor-Id':'test-user-'+phone,'X-Actor-Role':role,'X-Actor-Phone':phone};
}
async function sourceDigest() {
  const files: string[] = [];
  async function walk(dir: string) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const path = dir + '/' + e.name;
      if (e.isDirectory()) await walk(path);
      else files.push(path);
    }
  }
  await walk('src');
  const h = createHash('sha256');
  for (const p of files.sort()) {
    h.update(p);
    h.update(await readFile(p));
  }
  return h.digest('hex');
}
test(
  'v2 trusted loopback HTTP workflows on isolated supplied MySQL schema',
  { timeout: 120000 },
  async (t) => {
    assert.match(process.env.TEST_DATABASE_MANAGED_CONTAINER ?? '', /^platform-api-test-/);
    assert.equal(process.env.DB_NAME, 'platform_api_test');
    await rm('.test-results/v2-coverage.json', { force: true });
    const settings = databaseSettings({ ...process.env, NODE_ENV: 'production' });
    assert.ok(settings);
    const bootstrap = await createConnection({
      host: settings.host,
      port: settings.port,
      user: settings.user,
      password: settings.password,
      database: settings.database,
      allowPublicKeyRetrieval: true,
      multipleStatements: true,
    });
    await bootstrap.query('SET FOREIGN_KEY_CHECKS=0');
    await bootstrap.query(await readFile('docs/schema/mysql-9.4.sql', 'utf8'));
    await bootstrap.query('SET FOREIGN_KEY_CHECKS=1');
    await bootstrap.execute(
      "INSERT INTO dandorak_item (id,name,long_name,main_dish,price,item_type,included_item_set) VALUES (119,'운송','운송비','',1000,'SERVICE',NULL),(91,'수거','수거비','',700,'SERVICE',NULL),(501,'시험도시락','시험 도시락','테스트',10000,'PRODUCT','[502]'),(502,'시험음료','시험 음료','',1000,'GOODS',NULL),(504,'시험곁들임','시험 곁들임','',5000,'PRODUCT',NULL)"
    );
    await bootstrap.execute(
      "INSERT INTO dandorak_category (id,name) VALUES (1,'도시락'),(9,'선택'),(10,'곁들이')"
    );
    await bootstrap.execute(
      'INSERT INTO dandorak_item_position (seq,category_id,item_id) VALUES (1,1,501),(2,1,502),(1,10,504)'
    );
    await bootstrap.execute(
      "INSERT INTO district_master (province,district,minimum_order_amount,delivery_fee) VALUES ('V2_REGION','V2_DISTRICT',0,10000)"
    );
    await bootstrap.execute(
      "INSERT INTO dandorak_checklist (id,name) VALUES (3,'수거'),(51,'테스트')"
    );
    await bootstrap.execute(
      "INSERT INTO dandorak_client (phone,manager_phone,title,category_set,delivery_qty,pickup_qty) VALUES ('01011112222','01099990000','V2 거래처','[1,10]',1,2)"
    );
    await bootstrap.execute("INSERT INTO dandorak_employee (id,name,role) VALUES (51,'직원',2)");
    await bootstrap.execute(
      "INSERT INTO dandorak_sender (id,name,phone) VALUES (51,'김','01099998888')"
    );
    await bootstrap.execute(
      "INSERT INTO marketing_master (type,q_id,q_ctxt,a_id,a_ctxt) VALUES (1,'V2_Q','유입','V2_A','기타')"
    );
    await bootstrap.execute(
      "INSERT INTO sp_business (id,place_id,booking_business_id,business_name) VALUES (9001,9001,9002,'V2 통계')"
    );
    const db = new MysqlDatabase(settings);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(JobClock)
      .useValue({ now: () => new Date('2030-01-10T15:30:00+09:00') })
      .overrideProvider(MysqlDatabase)
      .useValue(db)
      .compile();
    const consolePassword = randomUUID(), consoleSecret = randomUUID();
    process.env.ADMIN_ID = 'mysql-console-test';
    process.env.SESSION_SECRET = consoleSecret;
    process.env.ADMIN_PASSWORD = 'hmac-sha256:' + createHmac('sha256', consoleSecret).update(consolePassword).digest('hex');
    const app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    const document = openApi(app);
    const seen = new Set<string>();
    const failures: string[] = [];
    const adminCaller = () => caller();
    const customerCaller = () => caller('CUSTOMER');
    async function call(
      apiId: string,
      method: string,
      path: string,
      options: {
        body?: unknown;
        query?: Record<string, unknown>;
        version?: string;
        key?: string;
        caller?: Record<string,string>;
        status?: number;
      } = {}
    ) {
      const client = supertest(app.getHttpServer()) as unknown as Record<
        string,
        (path: string) => HttpTest
      >;
      let req = client[method.toLowerCase()]!(path).set(options.caller ?? await adminCaller());
      if (options.query) req = req.query(options.query);
      if (options.body !== undefined)
        req = req.set('Content-Type', 'application/json').send(JSON.stringify(options.body));
      if (options.key) req = req.set('Idempotency-Key', options.key);
      if (options.version) req = req.set('If-Match', options.version);
      if (implementedContracts.get(apiId)?.file?.includes('spreadsheet'))
        req = req.buffer(true).parse((response, done) => {
          const chunks: Buffer[] = [];
          response.on('data', (chunk: Buffer) => chunks.push(chunk));
          response.on('end', () => done(null, Buffer.concat(chunks)));
          response.on('error', done);
        });
      const response = await req;
      assert.equal(
        response.status,
        options.status ?? 200,
        apiId + ': ' + JSON.stringify(response.body)
      );
      const contract = implementedContracts.get(apiId);
      if (contract?.file && (options.status ?? 200) === 200) {
        assert.ok(String(response.headers['content-type']).startsWith(contract.file));
        assert.ok(response.headers['x-request-id']);
        seen.add(apiId);
        return response;
      }
      assert.equal(response.body.requestId, response.headers['x-request-id']);
      if ((options.status ?? 200) === 200) {
        const contract = implementedContracts.get(apiId);
        if (contract) {
          const validation = contract.response.safeParse(response.body.data);
          assert.ok(
            validation.success,
            apiId + ': ' + (validation.success ? '' : JSON.stringify(validation.error.issues))
          );
        }
        seen.add(apiId);
      }
      return response.body.data;
    }
    const scenario = async (name: string, fn: () => Promise<void>) => {
      let passed = false;
      await t.test(name, async () => {
        await fn();
        passed = true;
      });
      if (!passed) failures.push(name);
    };
    const keys = () => randomUUID();
    const date = '2030-01-10';
    const base = {
      orderDateTime: date + 'T12:00:00+09:00',
      phone: '01011112222',
      title: 'V2 주문',
      province: 'V2_REGION',
      district: 'V2_DISTRICT',
      roadAddress: 'V2 도로',
      latitude: 37.5,
      longitude: 127.0,
      items: [{ itemId: '501', quantity: 2 }],
    };
    let orderId = '',
      orderVersion = '',
      quoteId = '',
      paymentId = '',
      vendorId = '',
      vendorVersion = '',
      ledgerId = '',
      clientId = '';
    async function order() {
      const value = await call('DDK-056', 'GET', '/api/v1/dandorak/orders/' + orderId);
      orderVersion = value.version;
      return value;
    }
    try {
      await scenario('DB readiness and new local projects work without registration or credentials',async()=>{
        await supertest(app.getHttpServer()).get('/health/ready').expect(200);
        await supertest(app.getHttpServer()).get('/').expect(200);
        await supertest(app.getHttpServer()).get('/api/v1/dandorak/public/menu').expect(200);
        await call('DDK-133','GET','/api/v1/dandorak/public/menu',{caller:await caller('CUSTOMER','01011112222','new-local-project')});
        await call('DDK-058','GET','/api/v1/dandorak/orders/checklist',{caller:await customerCaller()});
        await call('DDK-011','GET','/api/v1/dandorak/dandorak-items',{caller:await customerCaller(),status:403});
        await supertest(app.getHttpServer()).get('/api/v1/dandorak/public/menu').set('X-Actor-Role','SUPER_ADMIN').expect(400);
      });
      await scenario(
        'reference, JSON preservation, customer catalog and read-only policy',
        async () => {
          await call('DDK-004', 'GET', '/api/v1/dandorak/customer/district-policy', {
            query: { province: 'V2_REGION', district: 'V2_DISTRICT' },
          });
          await call('DDK-011', 'GET', '/api/v1/dandorak/dandorak-items', {
            query: { keyword: '시험' },
          });
          await call('DDK-058', 'GET', '/api/v1/dandorak/orders/checklist');
          const menu = await call('DDK-133', 'GET', '/api/v1/dandorak/public/menu');
          assert.equal(
            menu[0].items.find((x: { id: number }) => x.id === 501).included_item_set,
            '[502]'
          );
          await call('DDK-051', 'GET', '/api/v1/dandorak/order-service-prices');
          const price = await call('DDK-052', 'POST', '/api/v1/dandorak/order-service-prices', {
            body: {
              items: [{ itemId: '501', quantity: 2 }],
              deliveryFee: '10000',
              pickupRequired: true,
            },
          });
          assert.equal(price.totalAmount, '20000');
          await call('DDK-007', 'GET', '/api/v1/dandorak/customer/marketing-survey', {
            query: { type: 1 },
          });
          await call('DDK-010', 'GET', '/api/v1/dandorak/customer/product-menus', {
            caller: await customerCaller(),
          });
          await call('DDK-006', 'GET', '/api/v1/dandorak/customer/goods-menus');
          await call('DDK-057', 'GET', '/api/v1/dandorak/orders/categories', {
            caller: await customerCaller(),
          });
          await call('DDK-059', 'GET', '/api/v1/dandorak/orders/keymap', {
            query: { categoryId: '1' },
            caller: await customerCaller(),
          });
          await call('DDK-054', 'GET', '/api/v1/dandorak/order/menu-candidates', {
            query: { q: '시험' },
            caller: await customerCaller(),
          });
          await call('DDK-055', 'POST', '/api/v1/dandorak/order/verified-items', {
            body: { ids: ['501'] },
            caller: await customerCaller(),
          });
          const countsBefore = await bootstrap.query('SELECT COUNT(*) FROM order_availability');
          await call('DDK-008', 'GET', '/api/v1/dandorak/customer/order-availability', {
            query: { date, time: '12:00', province: 'V2_REGION', district: 'V2_DISTRICT' },
          });
          const countsAfter = await bootstrap.query('SELECT COUNT(*) FROM order_availability');
          assert.deepEqual(countsAfter[0], countsBefore[0]);
          await call('DDK-053', 'POST', '/api/v1/dandorak/order/address-resolve', {
            body: { province: 'V2_REGION', district: 'V2_DISTRICT' },
          });
        }
      );
      await scenario(
        'preview and creation use the same calculation; simultaneous retries commit once',
        async () => {
          const before = await bootstrap.query('SELECT COUNT(*) AS n FROM dandorak_order_header');
          const preview = await call('DDK-127', 'POST', '/api/v1/dandorak/orders/preview', {
            body: base,
            caller: await customerCaller(),
          });
          assert.equal(preview.totalAmount, '21000');
          assert.deepEqual(
            (await bootstrap.query('SELECT COUNT(*) AS n FROM dandorak_order_header'))[0],
            before[0]
          );
          await supertest(app.getHttpServer()).post('/api/v1/dandorak/orders')
            .set('Idempotency-Key', keys()).send(base).expect(400);
          const key = keys(),
            context = await customerCaller();
          const results = await Promise.all(
            Array.from({ length: 4 }, () =>
              call('DDK-064', 'POST', '/api/v1/dandorak/orders', { body: base, key, caller: context })
            )
          );
          assert.equal(results.filter((x) => !x.replayed).length, 1);
          orderId = results[0].result.id;
          orderVersion = results[0].result.version;
          assert.equal(results[0].result.totalAmount, preview.totalAmount);
          assert.ok(results[0].result.notification.eventId);
          await call('DDK-064', 'POST', '/api/v1/dandorak/orders', {
            body: { ...base, title: '다른 요청' },
            key,
            caller: context,
            status: 409,
          });
          await call('DDK-056', 'GET', '/api/v1/dandorak/orders/' + orderId, {
            caller: await caller('CUSTOMER', '01022223333'),
            status: 403,
          });
        }
      );
      await scenario(
        'order and daily data projections use internal caller context and KST dates',
        async () => {
          const initial = await order();
          quoteId = String(initial.quotes[0].id);
          for (const [api, path, q] of [
            ['DDK-009', 'customer/orders', {}],
            ['DDK-050', 'order-lookup', { startDate: date, endDate: date }],
            ['DDK-061', 'orders/history', {}],
            ['DDK-062', 'orders/recent', {}],
            ['DDK-063', 'orders/by-date', { date }],
            ['DDK-001', 'admin-orders', { date }],
            ['DDK-012', 'delivery-map', { date }],
            ['DDK-016', 'delivery', { date }],
            ['DDK-027', 'kitchen', { date }],
            ['DDK-038', 'order-audit', { date }],
          ] as const)
            await call(api, 'GET', '/api/v1/dandorak/' + path, { query: q });
          await call('DDK-005', 'GET', '/api/v1/dandorak/customer/duplicate-orders', {
            query: { date, phone: base.phone },
            caller: await customerCaller(),
          });
          await call('DDK-040', 'GET', '/api/v1/dandorak/order-detail', { query: { id: orderId } });
          await call('DDK-046', 'GET', '/api/v1/dandorak/order-lookup/' + orderId);
          for (const [api, path, body] of [
            [
              'DDK-013',
              'delivery-map/geocode',
              {
                headerId: orderId,
                roadAddress: 'V2 도로 수정',
                latitude: 37.51,
                longitude: 127.01,
              },
            ],
            [
              'DDK-014',
              'delivery-map/geocode-select',
              { headerId: orderId, roadAddress: 'V2 도로', latitude: 37.5, longitude: 127 },
            ],
            [
              'DDK-015',
              'delivery-map/assignment',
              { headerId: orderId, senderId: 51, idx: 1, departTime: '1100' },
            ],
            ['DDK-028', 'kitchen', { headerId: orderId, senderId: 51, idx: 2 }],
            ['DDK-017', 'delivery', { id: orderId, completeFlag: '1' }],
            ['DDK-041', 'order-detail', { id: orderId, officePaymentYn: true }],
          ] as const) {
            const current = await order();
            await call(api, 'PATCH', '/api/v1/dandorak/' + path, {
              body,
              key: keys(),
              version: current.version,
            });
          }
          await call('DDK-131', 'GET', '/api/v1/dandorak/delivery-contacts', {
            query: { orderId },
          });
          await call('DDK-045', 'PATCH', '/api/v1/dandorak/order-lookup/' + orderId + '/printed', {
            body: {},
            key: keys(),
            version: (await order()).version,
          });
          await bootstrap.execute(
            'UPDATE dandorak_order_header SET notify_status=1,notify_type=1 WHERE id=?',
            [orderId]
          );
          await call('DDK-036', 'GET', '/api/v1/dandorak/monthly-status/notifications');
          await call('DDK-037', 'PATCH', '/api/v1/dandorak/monthly-status/notifications', {
            body: { orderId },
            key: keys(),
            version: (await order()).version,
          });
        }
      );
      await scenario(
        'quote editing and multiple payment requests survive ordinary order edits',
        async () => {
          await call('DDK-096', 'GET', '/api/v1/dandorak/quote/detail', { query: { id: quoteId } });
          await call('DDK-097', 'GET', '/api/v1/dandorak/quote/by-order', { query: { orderId } });
          const q = await call('DDK-096', 'GET', '/api/v1/dandorak/quote/detail', {
            query: { id: quoteId },
          });
          await call('DDK-099', 'PUT', '/api/v1/dandorak/quote', {
            body: {
              quote_id: quoteId,
              discount_amount: '0',
              details: [{ menu_name: '편집 견적', quantity: 1, unit_price: '20000' }],
            },
            key: keys(),
            version: q.version,
          });
          const created = await call('DDK-087', 'POST', '/api/v1/dandorak/payment-requests', {
            body: {
              orderId,
              paymentMethod: 'BANK_TRANSFER',
              receiptType: 'TAX_INVOICE',
              taxInvoiceBusinessNumber: '1234567890',
              taxInvoiceCompanyName: 'V2 거래처',
              taxInvoiceEmail: 'test@example.invalid',
            },
            key: keys(),
          });
          paymentId = created.result.id;
          const before = await order();
          const modified = await call('DDK-065', 'PATCH', '/api/v1/dandorak/orders/' + orderId, {
            body: { items: [{ itemId: '501', quantity: 3 }] },
            key: keys(),
            version: before.version,
          });
          assert.equal(modified.result.totalAmount, '31000');
          const after = await order();
          assert.equal(after.quotes[0].final_amount, 20000);
          assert.equal(after.paymentRequests.length, 2);
          await call('DDK-065', 'PATCH', '/api/v1/dandorak/orders/' + orderId, {
            body: { title: 'stale' },
            key: keys(),
            version: before.version,
            status: 409,
          });
          const separate = await bootstrap.execute(
            "INSERT INTO dandorak_order_header (phone,title,order_date) VALUES ('01011112222','V2 가견적','2030-01-10 03:00:00')"
          );
          const separateId = String((separate[0] as { insertId: number }).insertId);
          await bootstrap.execute(
            "INSERT INTO dandorak_order_detail (header_id,item_id,menu_name,quantity,unit_price) VALUES (?,501,'시험',1,10000)",
            [separateId]
          );
          await call('DDK-098', 'POST', '/api/v1/dandorak/quote', {
            body: { order_header_id: separateId },
            key: keys(),
          });
        }
      );
      await scenario(
        'payment request lifecycle and encrypted storage exclude plaintext card responses',
        async () => {
          await call('DDK-084', 'GET', '/api/v1/dandorak/payment-requests/by-order', {
            query: { orderId },
            caller: await customerCaller(),
          });
          await call('DDK-086', 'GET', '/api/v1/dandorak/payment-requests/list', {
            query: { orderId },
          });
          let p = await call('DDK-085', 'GET', '/api/v1/dandorak/payment-requests/detail', {
            query: { detailId: paymentId },
          });
          await call('DDK-089', 'PATCH', '/api/v1/dandorak/payment-requests/tax-completed', {
            body: { id: paymentId, completed: true },
            key: keys(),
            version: p.version,
          });
          p = await call('DDK-085', 'GET', '/api/v1/dandorak/payment-requests/detail', {
            query: { detailId: paymentId },
          });
          await call('DDK-090', 'PATCH', '/api/v1/dandorak/payment-requests/completed', {
            body: { id: paymentId, completed: true },
            key: keys(),
            version: p.version,
          });
          const card = await call('DDK-087', 'POST', '/api/v1/dandorak/payment-requests', {
            body: {
              orderId,
              paymentMethod: 'CARD_ONLINE',
              cardNumber: '4242424242424242',
              cardExpiryMonth: 12,
              cardExpiryYear: 2099,
            },
            key: keys(),
          });
          const cardRow = await call('DDK-085', 'GET', '/api/v1/dandorak/payment-requests/detail', {
            query: { detailId: card.result.id },
          });
          assert.equal(cardRow.hasStoredCard, true);
          assert.ok(!JSON.stringify(cardRow).includes('4242424242424242'));
          const raw = await bootstrap.execute(
            'SELECT card_number_encrypted FROM order_payment_request WHERE id=?',
            [card.result.id]
          );
          assert.match(
            String((raw[0] as Array<{ card_number_encrypted: string }>)[0]?.card_number_encrypted),
            /^tenapi-v1:/
          );
          const key = keys();
          const args = { body: { id: card.result.id }, key, version: cardRow.version };
          await call('DDK-088', 'DELETE', '/api/v1/dandorak/payment-requests', args);
          const replay = await call('DDK-088', 'DELETE', '/api/v1/dandorak/payment-requests', args);
          assert.equal(replay.replayed, true);
        }
      );
      await scenario(
        'cancel/restore are explicit, owner-checked and keep availability synchronized',
        async () => {
          let state = await order();
          const args = {
            body: {},
            key: keys(),
            version: state.version,
            caller: await customerCaller(),
          };
          const cancelled = await call(
            'DDK-047',
            'POST',
            '/api/v1/dandorak/orders/' + orderId + '/cancel',
            args
          );
          assert.equal(cancelled.result.notification.type, 'ORDER_CANCELLED');
          const replay = await call(
            'DDK-047',
            'POST',
            '/api/v1/dandorak/orders/' + orderId + '/cancel',
            args
          );
          assert.equal(replay.result.notification.eventId, cancelled.result.notification.eventId);
          state = await order();
          assert.equal(state.order.cancel_yn, 1);
          await call('DDK-132', 'POST', '/api/v1/dandorak/orders/' + orderId + '/restore', {
            body: {},
            key: keys(),
            version: state.version,
            caller: await customerCaller(),
            status: 403,
          });
          await call('DDK-132', 'POST', '/api/v1/dandorak/orders/' + orderId + '/restore', {
            body: {},
            key: keys(),
            version: state.version,
          });
          assert.equal((await order()).order.cancel_yn, 0);
        }
      );
      await scenario(
        'ledger appends and historical edits recalculate following balances atomically',
        async () => {
          const b = { ledgerKey: base.phone, orderId, orderAmount: '31000', paymentAmount: '0' };
          const first = await call('DDK-031', 'POST', '/api/v1/dandorak/ledger-management', {
            body: b,
            key: keys(),
          });
          ledgerId = first.result.id;
          await call('DDK-031', 'POST', '/api/v1/dandorak/ledger-management', {
            body: {
              ledgerKey: base.phone,
              orderAmount: '0',
              paymentAmount: '100',
              adjustmentAmount: '-20',
            },
            key: keys(),
          });
          const entries = await call(
            'DDK-030',
            'GET',
            '/api/v1/dandorak/ledger-management/entries',
            { query: { ledgerKey: base.phone } }
          );
          assert.equal(entries.rows.at(-1).current_balance, '30880');
          const original = entries.rows.find((row: { id: string }) => row.id === ledgerId);
          await call('DDK-032', 'PATCH', '/api/v1/dandorak/ledger-management', {
            body: { ...b, id: ledgerId, orderAmount: '30000' },
            key: keys(),
            version: original.version,
          });
          const updated = await call(
            'DDK-030',
            'GET',
            '/api/v1/dandorak/ledger-management/entries',
            { query: { ledgerKey: base.phone } }
          );
          assert.equal(updated.rows.at(-1).current_balance, '29880');
          await call('DDK-029', 'GET', '/api/v1/dandorak/ledger-management/orders', {
            query: { ledgerKey: base.phone },
          });
        }
      );
      await scenario(
        'tax recipient CRUD/aliases and schedule updates enforce versions',
        async () => {
          const vendor = await call('DDK-126', 'POST', '/api/v1/dandorak/tax-invoice/entities', {
            body: { officialName: 'V2 테스트', phone: base.phone, channelNickname: 'V2' },
            key: keys(),
          });
          vendorId = vendor.result.id;
          let detail = await call(
            'DDK-123',
            'GET',
            '/api/v1/dandorak/tax-invoice/entities/' + vendorId
          );
          await call(
            'DDK-121',
            'POST',
            '/api/v1/dandorak/tax-invoice/entities/' + vendorId + '/alias',
            {
              body: { keyword: 'V2 별칭', keywordType: 'NAME' },
              key: keys(),
              version: detail.version,
            }
          );
          await call('DDK-125', 'GET', '/api/v1/dandorak/tax-invoice/entities', {
            query: { keyword: '별칭' },
          });
          detail = await call(
            'DDK-123',
            'GET',
            '/api/v1/dandorak/tax-invoice/entities/' + vendorId
          );
          const alias = detail.aliases.find((a: { keyword: string }) => a.keyword === 'V2 별칭');
          await call(
            'DDK-122',
            'DELETE',
            '/api/v1/dandorak/tax-invoice/entities/' + vendorId + '/alias',
            { query: { keywordId: alias.keyword_id }, key: keys(), version: detail.version }
          );
          detail = await call(
            'DDK-123',
            'GET',
            '/api/v1/dandorak/tax-invoice/entities/' + vendorId
          );
          await call('DDK-124', 'PATCH', '/api/v1/dandorak/tax-invoice/entities/' + vendorId, {
            body: { memo: 'V2 변경' },
            key: keys(),
            version: detail.version,
          });
          await call('DDK-113', 'GET', '/api/v1/dandorak/schedule', {
            query: { startDate: date, endDate: date },
          });
          const created = await call('DDK-114', 'PATCH', '/api/v1/dandorak/schedule', {
            body: { employee_id: '51', date, role: 2 },
            key: keys(),
          });
          await call('DDK-114', 'PATCH', '/api/v1/dandorak/schedule', {
            body: { employee_id: '51', date, role: 3 },
            key: keys(),
            version: created.result.version,
          });
        }
      );
      await scenario('statistics and customer/regular data use actual customer records', async () => {
        for (const [api, path] of [
          ['DDK-115', 'daily'],
          ['DDK-116', 'weekday-monthly'],
          ['DDK-117', 'daily-item'],
          ['DDK-118', 'daily-category'],
          ['DDK-119', 'monthly-item'],
          ['DDK-120', 'monthly-category'],
        ] as const)
          await call(api, 'GET', '/api/v1/dandorak/settlement/' + path, {
            query: { startDate: date, endDate: date },
          });
        const administrator={'X-Internal-Client':'test-ops','X-Actor-Id':'test-admin-no-phone','X-Actor-Role':'ADMIN'};
        const initial = await call('DDK-108','GET','/api/v1/dandorak/regular-orders/bootstrap',{caller:administrator});
        assert.ok(initial.menus.length > 0);
        await call('DDK-135', 'POST', '/api/v1/dandorak/identity/resolve', {
          body: { value: base.phone },
          caller: await customerCaller(),
        });
        const bootstrap = await call(
          'DDK-108',
          'GET',
          '/api/v1/dandorak/regular-orders/bootstrap',
          { caller: await customerCaller() }
        );
        clientId = String(bootstrap.clients.rows[0].id);
        await call('DDK-109', 'GET', '/api/v1/dandorak/regular-orders/history', {
          query: { clientId },
          caller: await customerCaller(),
        });
        await call('DDK-060', 'GET', '/api/v1/dandorak/orders/payment-profile', {
          query: { phone: base.phone },
          caller: await customerCaller(),
        });
        await call('DDK-110', 'GET', '/api/v1/dandorak/regular-orders/payment-profile', {
          query: { clientId },
          caller: await customerCaller(),
        });
        await call('DDK-112', 'GET', '/api/v1/dandorak/regular-orders/invoice-range', {
          query: { clientId, startMonth: '2030-01', endMonth: '2030-01' },
          caller: await customerCaller(),
        });
      });
      await scenario(
        'collected raw JSON/normalized metrics and push token DB data require no external execution',
        async () => {
          await call('DDK-034', 'GET', '/api/v1/dandorak/marketing-analysis/monthly', {
            query: { businessId: '9002', month: '2030-01' },
          });
          const business = await bootstrap.query('SELECT id FROM sp_business WHERE place_id=9001');
          const businessId = String((business[0] as Array<{ id: string }>)[0]!.id);
          const dataset = {
            businessId,
            periodType: 'monthly',
            startDate: '2030-01-01',
            endDate: '2030-01-31',
            metrics: [
              {
                source: 'place',
                category: 'views',
                metricCode: 'V2_COUNT',
                metricName: '조회',
                valueScope: 'daily',
                metricDate: date,
                value: '1234.5678',
              },
            ],
          };
          await call('DDK-035', 'POST', '/api/v1/dandorak/marketing-analysis/naver/import', {
            body: dataset,
            key: keys(),
          });
          await call('DDK-033', 'POST', '/api/v1/dandorak/marketing-analysis/extension/import', {
            body: {
              captureId: 'V2_CAPTURE',
              source: 'place',
              targetType: 'place',
              extensionVersion: 'v2',
              capturedAt: date + 'T12:00:00+09:00',
              placeId: '9001',
              bookingBusinessId: '9002',
              requestUrl: 'https://example.invalid/collected',
              requestMethod: 'GET',
              responseStatus: 200,
              responseBodyJson: '{"count":9007199254740993}',
              dataset: {
                ...dataset,
                metrics: [{ ...dataset.metrics[0], metricCode: 'V2_OTHER', metricName: '기타' }],
              },
            },
            key: keys(),
          });
          await call('DDK-034', 'GET', '/api/v1/dandorak/marketing-analysis/monthly', {
            query: { businessId, month: '2030-01' },
          });
          const context = await customerCaller();
          await call('DDK-093', 'PATCH', '/api/v1/dandorak/push/subscription', {
            body: { deviceFingerprint: 'V2_DEVICE', fcmToken: 'V2_TOKEN' },
            caller: context,
          });
          const subscription = await call('DDK-094', 'POST', '/api/v1/dandorak/push/subscription', {
            body: { deviceFingerprint: 'V2_DEVICE', fcmToken: 'V2_TOKEN' },
            key: keys(),
            caller: context,
          });
          assert.equal(subscription.result.registered, true);
        }
      );

      await scenario(
        'metadata audit, monthly settlement and protected DB readiness query real data',
        async () => {
          const editPreview = await call('DDK-127', 'POST', '/api/v1/dandorak/orders/preview', {
            body: { orderId, changes: { remarks: '계산만' } },
          });
          assert.ok(editPreview.totalAmount);
          await call('DDK-134', 'GET', '/api/v1/health/ready');
          const current = await order();
          await call('DDK-039', 'PUT', '/api/v1/dandorak/order-audit', {
            body: {
              recordId: orderId,
              deliveryLocation: '합성 장소',
              remarks: '검수',
              checklistIds: [51],
            },
            key: keys(),
            version: current.version,
          });
          const after = await order();
          const metadata = JSON.parse(after.order.remarks);
          assert.equal(metadata.remarks, '검수');
          assert.deepEqual(metadata.checklist, ['51']);
          assert.equal(after.order.detailedAddress, '합성 장소');
          await call('DDK-083', 'GET', '/api/v1/dandorak/payment-requests/monthly', {
            query: { orderId },
            caller: await customerCaller(),
          });
          const settlement = await call(
            'DDK-111',
            'GET',
            '/api/v1/dandorak/regular-orders/settlement',
            {
              query: { clientId, startMonth: '2030-01', endMonth: '2030-01' },
              caller: await customerCaller(),
            }
          );
          assert.ok(BigInt(settlement[0].amount) > 0n);
        }
      );
      await scenario(
        'operation lookup, recovery, abort tombstone and concurrent abort fence',
        async () => {
          const key = keys(),
            scope = canonicalJson(['test-ops', 'test-user-' + base.phone, 'DDK-064', 'orders/new']),
            requestId = operationStorageKey(scope, key);
          await call('DDK-129', 'POST', '/api/v1/dandorak/operations/' + requestId + '/resolve', {
            body: {},
          });
          await call('DDK-130', 'POST', '/api/v1/dandorak/operations/' + requestId + '/abort', {
            body: { action: 'DDK-064', resource: 'orders/new' },
            key,
          });
          const aborted = await call('DDK-128', 'GET', '/api/v1/dandorak/operations/' + requestId);
          assert.equal(aborted.state, 'ABORTED');
          await call('DDK-064', 'POST', '/api/v1/dandorak/orders', {
            body: base,
            key,
            status: 409,
          });
          const systemCaller = { 'X-Internal-Client': 'new-local-project' };
          const saved = await call('DDK-064', 'POST', '/api/v1/dandorak/orders', {
            body: base, key: keys(), caller: systemCaller,
          });
          const result = await call(
            'DDK-128',
            'GET',
            '/api/v1/dandorak/operations/' + saved.operationId, { caller: systemCaller }
          );
          assert.equal(result.committed, true);
          assert.equal(result.result.id, saved.result.id);
          await call('DDK-128', 'GET', '/api/v1/dandorak/operations/' + saved.operationId, {
            caller: await caller('CUSTOMER', '01000000000'),
            status: 404,
          });
          const store = new MysqlCommandStore(db),
            commands = new IdempotentCommands(store),
            raceKey = keys(),
            identity = {
              clientId: 'test-ops',
              actorId: 'abort-test',
              action: 'DDK-064',
              resourceKey: 'orders/new',
            };
          const raceScope = canonicalJson([
            identity.clientId,
            identity.actorId,
            identity.action,
            identity.resourceKey,
          ]);
          let entered!: () => void, release!: () => void;
          const enteredPromise = new Promise<void>((r) => (entered = r)),
            barrier = new Promise<void>((r) => (release = r));
          const task = commands.execute({
            identity,
            key: raceKey,
            input: {},
            authorize: async () => {},
            work: async (tx) => {
              await tx.sql.query(
                "INSERT INTO dandorak_checklist(name) VALUES ('V2_ABORT_ROLLBACK')"
              );
              entered();
              await barrier;
              return { ok: true };
            },
          });
          const rejected = assert.rejects(task);
          await enteredPromise;
          await store.abort(raceScope, raceKey);
          release();
          await rejected;
          const count = await db.session((s) =>
            s.query("SELECT COUNT(*) AS n FROM dandorak_checklist WHERE name='V2_ABORT_ROLLBACK'")
          );
          assert.equal(String(count[0]?.n), '0');
          assert.equal(
            (
              await store.lookup(
                operationStorageKey(raceScope, raceKey),
                operationOwner(identity.clientId, identity.actorId)
              )
            )?.state,
            'ABORTED'
          );
        }
      );
      await scenario(
        'document responses escape HTML and render persisted quote details',
        async () => {
          await call(
            'DDK-042',
            'GET',
            '/api/v1/dandorak/order-lookup/' + orderId + '/comparative-quote/draft'
          );
          await call(
            'DDK-043',
            'GET',
            '/api/v1/dandorak/order-lookup/' + orderId + '/comparative-quote/html'
          );
          const edited = await call(
            'DDK-044',
            'POST',
            '/api/v1/dandorak/order-lookup/' + orderId + '/comparative-quote',
            {
              body: {
                lines: [
                  {
                    menuName: '<script>alert(1)</script>',
                    quantity: 2,
                    unitPrice: '9007199254740993',
                  },
                ],
              },
            }
          );
          assert.ok(edited.text.includes('&lt;script&gt;'));
          assert.ok(edited.text.includes('18014398509481986'));
          assert.ok(!edited.text.includes('<script>'));
          await call('DDK-048', 'GET', '/api/v1/dandorak/order-lookup/consolidated-quote', {
            query: { orderId },
          });
          await call('DDK-049', 'POST', '/api/v1/dandorak/order-lookup/consolidated-quote', {
            body: { quoteIds: [quoteId], clientTitle: '시험', quoteDate: date },
          });
          await call('DDK-026', 'GET', '/api/v1/dandorak/invoice', {
            query: { id: quoteId },
            caller: await customerCaller(),
          });
          await call('DDK-095', 'GET', '/api/v1/dandorak/quote/print', {
            query: { id: quoteId, watermark: '시험' },
          });
          await call('DDK-107', 'GET', '/api/v1/dandorak/regular-orders/invoice-batch', {
            query: { ids: orderId },
          });
          await call('DDK-026', 'GET', '/api/v1/dandorak/invoice', {
            query: { id: quoteId },
            caller: await caller('CUSTOMER', '01000000000'),
            status: 403,
          });
        }
      );
      await scenario(
        'actual Excel preview, duplicate recheck, selected-row insert and tax export round trip',
        async () => {
          const workbook = new ExcelJS.Workbook(),
            sheet = workbook.addWorksheet('합성 승인');
          sheet.addRow(['거래일자', '승인번호', '승인금액', '거래구분', '카드번호']);
          sheet.addRow(['2030-01-10', 'V2_IMPORT_1', '12345', '승인', '1234567890123456']);
          sheet.addRow(['2030-01-10', 'V2_IMPORT_CANCEL', '-12345', '취소', '****3456']);
          const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
          const multipart = await supertest(app.getHttpServer())
            .post('/api/v1/dandorak/payment-management/upload')
            .set(await adminCaller())
            .attach('file', bytes, {
              filename: 'synthetic.xlsx',
              contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            })
            .expect(200);
          assert.equal(multipart.body.data.kind, 'card');
          const fileBase64 = bytes.toString('base64');
          const preview = await call(
            'DDK-082',
            'POST',
            '/api/v1/dandorak/payment-management/upload',
            { body: { fileBase64 } }
          );
          assert.equal(preview.rows[0].data.card_number, '****3456');
          assert.equal(preview.rows[1].cancelled, true);
          const applied = await call(
            'DDK-081',
            'POST',
            '/api/v1/dandorak/payment-management/upload/apply',
            {
              body: {
                fileBase64,
                selectedExternalIds: [preview.rows[0].externalId],
                previewKey: preview.previewKey,
              },
              key: keys(),
            }
          );
          assert.equal(applied.result.insertedIds.length, 1);
          const duplicate = await call(
            'DDK-082',
            'POST',
            '/api/v1/dandorak/payment-management/upload',
            { body: { fileBase64 } }
          );
          assert.equal(duplicate.rows[0].duplicate, true);
          await call('DDK-081', 'POST', '/api/v1/dandorak/payment-management/upload/apply', {
            body: {
              fileBase64,
              selectedExternalIds: [preview.rows[0].externalId],
              previewKey: preview.previewKey,
            },
            key: keys(),
            status: 409,
          });
          await bootstrap.execute(
            "UPDATE order_payment_request SET tax_invoice_ceo_name='합성 대표' WHERE id=?",
            [paymentId]
          );
          const taxBody = { orderIds: [orderId] },
            tax = await call(
              'DDK-091',
              'POST',
              '/api/v1/dandorak/payment-requests/tax-invoice-excel/preview',
              { body: taxBody }
            );
          assert.equal(tax.valid, true);
          assert.equal(tax.drafts[0].total, '20000');
          assert.equal(BigInt(tax.drafts[0].supply) + BigInt(tax.drafts[0].tax), 20000n);
          const download = await call(
            'DDK-092',
            'POST',
            '/api/v1/dandorak/payment-requests/tax-invoice-excel/download',
            { body: taxBody }
          );
          const parsed = new ExcelJS.Workbook();
          await parsed.xlsx.load(download.body);
          assert.equal(String(parsed.worksheets[0]!.getRow(7).getCell(11).value), '1234567890');
          assert.equal(
            Number(parsed.worksheets[0]!.getRow(7).getCell(20).value) +
              Number(parsed.worksheets[0]!.getRow(7).getCell(21).value),
            20000
          );
        }
      );
      await scenario(
        'mapping previews, stale rejection, temporary groups, whole-group completion and remain lifecycle',
        async () => {
          async function quote(amount: string) {
            const result = await bootstrap.execute(
              'INSERT INTO dandorak_quote_header(order_header_id,final_amount,total_amount,created_at) VALUES (?,?,?,?)',
              [orderId, amount, amount, '2030-01-10 01:00:00']
            );
            return { type: 'quote', id: String((result[0] as { insertId: number }).insertId) };
          }
          async function card(amount: string) {
            const result = await bootstrap.execute(
              "INSERT INTO card_approval_details(approval_amount,transaction_date,cancel_yn,status) VALUES (?,'2030-01-10',0,'initial')",
              [amount]
            );
            return { type: 'card', id: String((result[0] as { insertId: number }).insertId) };
          }
          const selection = {
            groupId: null,
            left: [await quote('10000')],
            right: [await card('9000')],
          };
          const p = await call(
            'DDK-078',
            'POST',
            '/api/v1/dandorak/payment-management/remain-mapping/preview',
            { body: selection }
          );
          const temporary = await call(
            'DDK-070',
            'POST',
            '/api/v1/dandorak/payment-management/manual-mapping/apply-temporary',
            { body: { ...selection, previewKey: p.previewKey }, key: keys() }
          );
          const groupId = temporary.result.groupId;
          await call(
            'DDK-073',
            'POST',
            '/api/v1/dandorak/payment-management/manual-mapping/group-load',
            { body: selection.left[0] }
          );
          const current = await call(
            'DDK-078',
            'POST',
            '/api/v1/dandorak/payment-management/remain-mapping/preview',
            { body: { ...selection, groupId } }
          );
          const completed = await call(
            'DDK-072',
            'POST',
            '/api/v1/dandorak/payment-management/manual-mapping/complete',
            { body: { ...selection, groupId, previewKey: current.previewKey }, key: keys() }
          );
          assert.ok(completed.result.remainId);
          const remainId = completed.result.remainId,
            settle = {
              groupId: null,
              left: [{ type: 'remain', id: remainId }],
              right: [await card('1000')],
            };
          const p2 = await call(
            'DDK-078',
            'POST',
            '/api/v1/dandorak/payment-management/remain-mapping/preview',
            { body: settle }
          );
          const temp2 = await call(
            'DDK-075',
            'POST',
            '/api/v1/dandorak/payment-management/remain-mapping/apply/temporary',
            { body: { ...settle, previewKey: p2.previewKey }, key: keys() }
          );
          const p3 = await call(
            'DDK-078',
            'POST',
            '/api/v1/dandorak/payment-management/remain-mapping/preview',
            { body: { ...settle, groupId: temp2.result.groupId } }
          );
          await call(
            'DDK-076',
            'POST',
            '/api/v1/dandorak/payment-management/remain-mapping/apply/complete',
            {
              body: { ...settle, groupId: temp2.result.groupId, previewKey: p3.previewKey },
              key: keys(),
            }
          );
          const other = { groupId: null, left: [await quote('8000')], right: [await card('7000')] },
            p4 = await call(
              'DDK-078',
              'POST',
              '/api/v1/dandorak/payment-management/remain-mapping/preview',
              { body: other }
            );
          const manual = await call(
            'DDK-071',
            'POST',
            '/api/v1/dandorak/payment-management/manual-mapping/apply',
            { body: { ...other, previewKey: p4.previewKey }, key: keys() }
          );
          const q = { from: '2029-01-01', to: '2030-01-01' };
          await call(
            'DDK-074',
            'GET',
            '/api/v1/dandorak/payment-management/manual-mapping/sources',
            { query: { from: date, to: date } }
          );
          const remains = await call(
            'DDK-079',
            'GET',
            '/api/v1/dandorak/payment-management/remain-mapping/sources',
            { query: { from: '2026-12-10', to: '2027-12-10' } }
          ); // newly-created audit date is independent from source date
          const store = await db.session((s) =>
            s.query('SELECT * FROM settle_remained WHERE id=?', [manual.result.remainId])
          );
          const maps = await db.session((s) =>
            s.query('SELECT * FROM dandorak_payment_order_map WHERE remain_id=?', [
              manual.result.remainId,
            ])
          );
          const { version } = await import('../../src/dandorak/api/validation');
          await call(
            'DDK-077',
            'POST',
            '/api/v1/dandorak/payment-management/remain-mapping/force-complete',
            {
              body: {
                remainId: manual.result.remainId,
                memo: '합성 수동 소진',
                version: version([store[0], maps]),
              },
              key: keys(),
            }
          );
          const qauto = await quote('54321'),
            cauto = await card('54321'),
            autoBody = { from: date, to: date, stage: 'card' };
          const auto = await call(
            'DDK-068',
            'POST',
            '/api/v1/dandorak/payment-management/auto-mapping/preview/step1',
            { body: autoBody }
          );
          const candidate = auto.candidates.find((c: { left: Array<{ id: string }> }) =>
            c.left.some((x) => x.id === qauto.id)
          );
          assert.ok(candidate);
          await call(
            'DDK-066',
            'POST',
            '/api/v1/dandorak/payment-management/auto-mapping/apply/step1',
            {
              body: {
                ...autoBody,
                candidateIds: [candidate.candidateId],
                previewKeys: [candidate.previewKey],
              },
              key: keys(),
            }
          );
          const selectedQuotes = [await quote('76543')],
            selectedPayments = [await card('76543')];
          const step2 = await call(
            'DDK-069',
            'POST',
            '/api/v1/dandorak/payment-management/auto-mapping/preview/step2',
            { body: { selectedQuotes, selectedPayments } }
          );
          await call(
            'DDK-067',
            'POST',
            '/api/v1/dandorak/payment-management/auto-mapping/apply/step2',
            {
              body: { selectedQuotes, selectedPayments, previewKey: step2.previewKey },
              key: keys(),
            }
          );
          await call('DDK-080', 'GET', '/api/v1/dandorak/payment-management', {
            query: { from: date, to: date },
          });
          await call(
            'DDK-071',
            'POST',
            '/api/v1/dandorak/payment-management/manual-mapping/apply',
            { body: { ...other, previewKey: p4.previewKey }, key: keys(), status: 409 }
          );
        }
      );
      await scenario(
        'internal data jobs aggregate/recalculate, deduplicate enqueue, lease and acknowledge without sending',
        async () => {
          await call('JOB-001', 'GET', '/api/v1/dandorak/internal/jobs/monthly-status', {
            query: { startDate: date },
          });

          await call('JOB-008', 'POST', '/api/v1/dandorak/internal/jobs/availability-recalculate', {
            body: { startDate: date, endDate: date },
            key: keys(),
          });
          await bootstrap.execute(
            "INSERT INTO dandorak_order_header(phone,title,order_date) VALUES ('01011112222','다음날 합성 주문','2030-01-11 03:00:00')"
          );
          const next = await bootstrap.query('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id');
          const nextId = String((next[0] as Array<{ id: string }>)[0]!.id);
          const sms = await call(
            'JOB-002',
            'GET',
            '/api/v1/dandorak/internal/jobs/next-day-sms-targets'
          );
          assert.ok(sms.some((x: { order: { id: string } }) => x.order.id === nextId));
          await bootstrap.execute(
            "INSERT INTO dandorak_order_detail(header_id,item_id,menu_name,quantity,unit_price) VALUES (?,501,'시험',1,10000)",
            [nextId]
          );
          await bootstrap.execute(
            "INSERT INTO order_payment_request(order_id,payment_method,receipt_type,requested_at,completed_yn) VALUES (?,'BANK_TRANSFER','NONE','2030-01-10 15:35:00',0)",
            [orderId]
          );
          for (const [code, target] of [
            ['PAYMENT_REQUEST_IMMINENT_ADMIN', 'ADMIN'],
            ['PAYMENT_REQUEST_DAILY_ADMIN', 'ADMIN'],
            ['TOMORROW_ORDER_REMINDER_CUSTOMER', 'CUSTOMER'],
            ['PENALTY_NOTICE_CUSTOMER', 'CUSTOMER'],
          ] as const) {
            await bootstrap.execute(
              "INSERT INTO push_templates(template_code,title_template,body_template,enabled_yn) VALUES (?,'합성 제목','합성 내용',1)",
              [code]
            );
            const result = await bootstrap.query('SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id');
            const templateId = String((result[0] as Array<{ id: string }>)[0]!.id);
            await bootstrap.execute(
              "INSERT INTO push_rules(rule_code,template_id,target_type,trigger_type,trigger_key,enabled_yn) VALUES (?,?,?,'SCHEDULE',?,1)",
              [code, templateId, target, code]
            );
          }
          for (const [api, path] of [
            ['JOB-003', 'payment-imminent'],
            ['JOB-004', 'payment-daily'],
            ['JOB-005', 'tomorrow-reminders'],
            ['JOB-006', 'penalty-notices'],
          ]) {
            const created = await call(api!, 'POST', '/api/v1/dandorak/internal/jobs/' + path, {
              body: {},
              key: keys(),
            });
            assert.ok(created.result.created > 0, api);
            const repeated = await call(api!, 'POST', '/api/v1/dandorak/internal/jobs/' + path, {
              body: {},
              key: keys(),
            });
            assert.equal(repeated.result.created, 0);
          }
          await bootstrap.execute(
            "INSERT INTO push_subscriptions(user_key,device_fingerprint,fcm_token,admin_device_yn,enabled_yn) VALUES ('01099998888','V2_ADMIN','V2_ADMIN_TOKEN',1,1)"
          );
          const lease = await call('JOB-007', 'POST', '/api/v1/dandorak/internal/jobs/push/claim', {
            body: {},
            key: keys(),
          });
          assert.ok(lease.result.job);
          const job = lease.result.job;
          await call('JOB-007', 'POST', '/api/v1/dandorak/internal/jobs/push/ack', {
            body: {
              jobId: job.jobId,
              leaseToken: '0'.repeat(32) + '.' + '0'.repeat(64),
              results: [],
            },
            key: keys(),
            status: 409,
          });
          const ack = {
            jobId: job.jobId,
            leaseToken: job.leaseToken,
            results: job.recipients.map((x: { subscriptionId: string }) => ({
              subscriptionId: x.subscriptionId,
              status: 'EXPIRED',
            })),
          };
          await call('JOB-007', 'POST', '/api/v1/dandorak/internal/jobs/push/ack', {
            body: ack, key: keys(), caller: await caller('ADMIN', '01011112222', 'other-local-project'), status: 409,
          });
          await call('JOB-007', 'POST', '/api/v1/dandorak/internal/jobs/push/ack', {
            body: ack,
            key: keys(),
          });
          const tokens = await db.session((s) =>
            s.query("SELECT enabled_yn FROM push_subscriptions WHERE device_fingerprint='V2_ADMIN'")
          );
          assert.equal(tokens[0]?.enabled_yn, 0);
        }
      );
      await scenario(
        'real capacity thresholds, internal system context and refused writes preserve data',
        async () => {
          await bootstrap.execute(
            "INSERT INTO district_master(province,district,minimum_order_amount,delivery_fee) VALUES ('V2_CAP','V2_CAP',50000,10000)"
          );
          const target = '2030-02-14';
          for (let i = 0; i < 15; i++) {
            await bootstrap.execute(
              "INSERT INTO dandorak_order_header(phone,title,order_date) VALUES ('01012345678','CAP','2030-02-14 03:00:00')"
            );
            if (i === 8 || i === 9 || i === 14) {
              const result = await call(
                'DDK-008',
                'GET',
                '/api/v1/dandorak/customer/order-availability',
                { query: { date: target, time: '12:00', province: 'V2_CAP', district: 'V2_CAP' } }
              );
              assert.equal(result.status, i === 8 ? 'smooth' : i === 9 ? 'busy' : 'closed');
              assert.equal(result.minimumOrderAmount, i === 8 ? '50000' : i === 9 ? '75000' : null);
            }
          }
          const context = await caller('CUSTOMER', '01012345678');
          const input = {
            ...base,
            phone: '01012345678',
            orderDateTime: target + 'T12:00:00+09:00',
            province: 'V2_CAP',
            district: 'V2_CAP',
            items: [{ itemId: '501', quantity: 10 }],
          };
          await call('DDK-064', 'POST', '/api/v1/dandorak/orders', {
            body: input,
            key: keys(),
            caller: context,
            status: 422,
          });
          await call('DDK-064', 'POST', '/api/v1/dandorak/orders', {
            body: { ...input, admin: true },
            key: keys(),
            caller: context,
            status: 400,
          });
          await call('DDK-127', 'POST', '/api/v1/dandorak/orders/preview', {
            body: { ...input, serviceChargeMode: 'MANUAL' },
            caller: context,
            status: 403,
          });
          const count = await bootstrap.query(
            "SELECT COUNT(*) AS n FROM dandorak_order_header WHERE title='CAP'"
          );
          assert.equal(Number((count[0] as Array<{ n: number }>)[0]!.n), 15);
        }
      );
      await scenario('authenticated console executes a real MySQL read and a confirmed idempotent write', async () => {
        const browser = supertest.agent(app.getHttpServer());
        const form = await browser.get('/console/login').expect(200);
        const csrf = /name="csrf" value="([a-f0-9]{64})"/.exec(form.text)![1]!;
        await browser.post('/console/login').type('form').send({ csrf, admin_id: 'mysql-console-test', admin_password: consolePassword }).expect(303);
        const page = await browser.get('/console').expect(200);
        const loggedCsrf = /data-csrf="([a-f0-9]{64})"/.exec(page.text)![1]!;
        const response = await browser.post('/console/api/execute').set('X-CSRF-Token', loggedCsrf).send({ operationId: 'DDK-004', query: { province: 'V2_REGION', district: 'V2_DISTRICT' } }).expect(200);
        assert.equal(response.body.status, 200);
        assert.equal(response.body.body.data.deliveryFee, 10000);
        const input = { operationId: 'DDK-064', body: { ...base, title: '콘솔 합성 주문' }, confirmation: true, idempotencyKey: keys() };
        const write = await browser.post('/console/api/execute').set('X-CSRF-Token', loggedCsrf).send(input).expect(200);
        assert.equal(write.body.status, 200);
        const replay = await browser.post('/console/api/execute').set('X-CSRF-Token', loggedCsrf).send(input).expect(200);
        assert.equal(replay.body.body.data.replayed, true);
        assert.equal(replay.body.body.data.result.id, write.body.body.data.result.id);
        const actual = await bootstrap.query('SELECT title FROM dandorak_order_header WHERE id=?', [write.body.body.data.result.id]);
        assert.equal((actual[0] as Array<{title:string}>)[0]!.title, '콘솔 합성 주문');
      });
      await scenario(
        'every counted endpoint has a concrete v2 route and passed response validation',
        async () => {
          for (const id of seen) {
            assert.ok([...specification.apis, ...specification.jobs].some((a) => a.id === id));
          }
          assert.equal(seen.size, 126);
          const operationIds: string[] = [];
          for (const path of Object.values(document.paths))
            for (const operation of Object.values(path ?? {})) {
              if (operation && typeof operation === 'object' && 'operationId' in operation)
                operationIds.push(String(operation.operationId));
            }
          assert.equal(new Set(operationIds).size, operationIds.length);
          const canonical = (path: string) => path.replace(/\{[^}]+\}/g, '{id}');
          for (const api of specification.apis) {
            const path = Object.entries(document.paths).find(
              ([path]) => canonical(path) === canonical(api.path)
            );
            assert.ok(path, api.id);
            assert.ok((path![1] as Record<string, unknown>)[api.method.toLowerCase()], api.id);
          }
        }
      );
      if (failures.length === 0) {
        await mkdir('.test-results', { recursive: true });
        await writeFile(
          '.test-results/v2-coverage.json',
          JSON.stringify(
            {
              version: 2,
              specSha256: specification.sha256,
              sourceDigest: await sourceDigest(),
              completedIds: [...seen].sort(),
              testedAt: new Date().toISOString(),
            },
            null,
            2
          )
        );
      }
    } finally {
      await app.close();
      await bootstrap.end();
    }
  }
);
