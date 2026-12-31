import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import mysql from 'mysql2/promise';
import { client } from './client.js';

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

test('HTTP → MySQL 9.4 with isolated schema and synthetic menu', async t => {
  const password = randomUUID();
  const id = docker('run', '-d', '--rm', '-p', '127.0.0.1::3306',
    '-e', 'MYSQL_DATABASE=fixture', '-e', 'MYSQL_ROOT_PASSWORD=' + password, 'mysql:9.4.0');
  try {
    const port = Number(docker('port', id, '3306/tcp').split(':').at(-1));
    for (let i = 0; ; i++) {
      if (docker('exec', id, 'sh', '-c', 'test -s /var/lib/mysql/public_key.pem && echo ready || echo waiting') === 'ready') break;
      if (i >= 120) throw new Error('MySQL key not ready');
      await sleep(500);
    }
    const serverPublicKey = docker('exec', id, 'cat', '/var/lib/mysql/public_key.pem');
    const pool = mysql.createPool({ serverPublicKey, host: '127.0.0.1', port, user: 'root', password,
      database: 'fixture', connectTimeout: 1500, charset: 'utf8mb4' });
    try {
      for (let i = 0; ; i++) {
        try { await pool.query('SELECT 1'); break; }
        catch (err) { if (i >= 60) throw err; await sleep(500); }
      }
      const schema = readFileSync(new URL('../스키마.md', import.meta.url), 'utf8');
      for (const table of ['dandorak_category', 'dandorak_item', 'dandorak_item_position']) {
        const start = schema.indexOf('CREATE TABLE IF NOT EXISTS `' + table + '`');
        assert.ok(start > 0);
        await pool.query(schema.slice(start, schema.indexOf(';\n', start)));
      }
      await pool.query("INSERT INTO dandorak_category (id,name) VALUES (1,'기본'),(2,'빈'),(7,'특선'),(9,'기타'),(10,'제외')");
      for (const [id, price, parts] of [
        [1, 16000, [6, { id: '5' }, 6, 999, 7]], [2, 9000], [3, 12000], [4, 10000],
        [5, 20], [6, 0], [7, 300], [8, -1], [9, 50000]
      ]) {
        await pool.execute('INSERT INTO dandorak_item (id,name,long_name,main_dish,price,included_item_set) VALUES (?,?,?,?,?,?)',
          [id, id === 7 ? '' : '상품' + id, '도시락', '메뉴', price, JSON.stringify(parts ?? null)]);
      }
      await pool.query(`INSERT INTO dandorak_item_position (seq,category_id,item_id) VALUES
        (1,7,1),(1,7,2),(1,1,3),(1,1,3),(1,9,4),(1,1,1),(1,7,5),
        (1,2,8),(1,10,3),(1,NULL,3),(1,2,NULL),(1,7,9)`);
      const request = await client(t, pool);
      assert.deepEqual((await request()).body, { ok: true });
      const imageIds = [1, 1, 2, 3, 4, 8, 9];
      const all = await request({ imageIds });
      assert.equal(all.status, 200, JSON.stringify(all.body));
      assert.deepEqual(all.body.categories.map(c => [c.id, c.minPrice, c.maxPrice]),
        [[1,12000,16000],[2,null,null],[7,9000,50000],[9,10000,10000]]);
      assert.deepEqual(all.body.items[0], { id: 1, categoryId: 7, shortName: '상품1', longName: '도시락',
        mainDish: '메뉴', price: 16000, includedItems: [{ id: 6, name: '상품6' }, { id: 5, name: '상품5' }] });
      for (const [sort, expected] of Object.entries({
        category: [1,2,9,1,3,3,4], price_asc: [2,1,9,4,3,3,1], price_desc: [1,3,3,4,9,1,2]
      })) {
        const { body } = await request({ imageIds, sort });
        assert.deepEqual(body.items.map(i => i.id), expected);
      }
      const filtered = await request({ imageIds, categories: [7,7], minPrice: 16000, maxPrice: 16000 });
      assert.deepEqual(filtered.body.categories, all.body.categories);
      assert.deepEqual(filtered.body.items, [all.body.items[0]]);
      const empty = await request({ imageIds: [] });
      assert.deepEqual(empty.body.items, []);
      assert.equal(empty.body.categories.length, 4);
      assert.ok(empty.body.categories.every(c => c.minPrice === null && c.maxPrice === null));
    } finally { await pool.end(); }
  } finally { docker('stop', '-t', '2', id); }
});
