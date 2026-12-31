import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { request } from '../s2/client.js';
import { token } from '../sandbox.js';

export async function seedLegacy(db) {
  const password = token();
  await db.query("CREATE USER 'legacy_sms'@'%' IDENTIFIED BY ?", [password]);
  for (const table of [
    'dandorak_order_header',
    'dandorak_order_detail',
    'dandorak_item',
    'dandorak_item_position',
    'dandorak_category'
  ]) {
    await db.query('GRANT SELECT ON internal_fixture.' + table + " TO 'legacy_sms'@'%'");
  }
  const account = {
    service: 'legacySms',
    tenant: 'tenant',
    token: token(),
    signingKey: token(),
    scopes: ['W124:read']
  };
  return { password, account };
}
export async function exerciseLegacy(url, db, port, legacy, s3, report, check) {
  report.phase = 'legacy-sms';
  const storedDate = '2037-11-01';
  const cases = [
    { storedDate, testMode: false },
    { storedDate, testMode: true },
    { storedDate: '2037-11-03', testMode: false }
  ];
  await db.query(`INSERT INTO dandorak_order_header(id,phone,order_date,cancel_yn) VALUES
 (97001,'fixture1','2037-11-01 00:00:00',0),(97002,'fixture2','2037-11-01 14:59:59',0),
 (97003,'fixture3','2037-11-01 15:00:00',1),(97004,'fixture4','2037-11-02 00:00:00',0)`);
  await db.query(
    'INSERT INTO dandorak_order_detail(header_id,item_id,quantity) VALUES (97001,1,3),(97003,2,1)'
  );
  const sms = s3.find((c) => c.scopes.includes('W068:read'));
  async function call(client, n, x, status = 200) {
    const { url: path, init } = request(client, n, x);
    const res = await fetch(url + path, init);
    assert.equal(res.status, status);
    return (await res.json()).data;
  }
  const current = { deliveryDate: storedDate, testMode: false };
  await call(sms, 124, cases[0], 403);
  await call(legacy.account, 68, current, 403);
  const orders = await call(sms, 68, current);
  assert.deepEqual(
    orders.map((r) => r.header.id),
    [97002, 97001]
  );
  const actual = [];
  for (const x of cases) actual.push(await call(legacy.account, 124, x));
  assert.equal(actual[0].length, 3);
  assert.ok(actual[0].find((r) => r.header.id === 97001).details.length > 1);
  assert.deepEqual(actual[0].find((r) => r.header.id === 97002).details, []);
  assert.equal(actual[1][0].header.id, 97003);
  assert.deepEqual(actual[2], []);
  if (report.pythonRequired) {
    report.phase = 'python-db222';
    const expected = JSON.parse(
      execFileSync('python3', ['verification/s7/reference.py'], {
        input: JSON.stringify({ port, password: legacy.password, cases }),
        timeout: 15000,
        env: {
          PATH: process.env.PATH,
          PYTHONPATH: process.env.S7_PYTHON_PATH ?? '',
          PYTHONDONTWRITEBYTECODE: '1'
        },
        stdio: ['pipe', 'pipe', 'pipe']
      })
    );
    assert.equal(expected[1][0].display, '11월 02일 00시 00분');
    for (const [i, rows] of actual.entries()) {
      assert.deepEqual(
        rows,
        expected[i].map(({ header, details }) => ({ header, details }))
      );
    }
  }
  report.s7 = { routes: 1, pythonCases: report.pythonRequired ? cases.length : 0, externalSends: 0 };
  await check();
}
