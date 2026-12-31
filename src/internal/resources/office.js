import { expect } from './input.js';

async function schedule(run, p) {
  // Lock the parent even when there is no schedule row yet.
  expect((await run('SELECT id FROM dandorak_employee WHERE id=? FOR UPDATE', p.id)).length);
  const rows = await run(
    'SELECT id FROM dandorak_schedule WHERE employee_id=? AND date=? FOR UPDATE',
    p.id,
    p.date
  );
  if (rows.length)
    await run(
      'UPDATE dandorak_schedule SET role=?,updated_at=NOW() WHERE employee_id=? AND date=?',
      p.role,
      p.id,
      p.date
    );
  else
    await run(
      'INSERT INTO dandorak_schedule(employee_id,date,role,created_at,updated_at) VALUES(?,?,?,NOW(),NOW())',
      p.id,
      p.date,
      p.role
    );
  return { ok: true, action: rows.length ? 'update' : 'insert' };
}
async function keyword(run, id, text, type) {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const result = await run(
    'INSERT INTO vendor_keyword(vendor_id,keyword,keyword_normalized,keyword_type) VALUES(?,?,?,?)',
    id,
    text,
    normalized,
    type
  );
  return result.insertId;
}
const digits = (value) => (value ? value.replace(/\D/g, '') : null);
export async function office(run, op, p) {
  if (op === 'W053') return schedule(run, p);
  if (op === 'W059') {
    const { insertId } = await run(
      `INSERT INTO vendor_master
 (official_name,phone,channel_nickname,business_no,business_no_digits,unique_no,unique_no_digits,representative_name,address,primary_email,memo)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      p.officialName,
      p.phone,
      p.channelNickname,
      p.businessNo,
      digits(p.businessNo),
      p.uniqueNo,
      digits(p.uniqueNo),
      p.representativeName,
      p.address,
      p.primaryEmail,
      p.memo
    );
    await keyword(run, insertId, p.officialName, 'OFFICIAL_NAME');
    if (p.businessNo) await keyword(run, insertId, p.businessNo, 'BUSINESS_NO');
    if (p.primaryEmail) await keyword(run, insertId, p.primaryEmail, 'EMAIL');
    return { vendorId: insertId };
  }
  const [vendor] = await run(
    'SELECT phone,channel_nickname AS channelNickname,primary_email AS primaryEmail,memo,address FROM vendor_master WHERE vendor_id=? FOR UPDATE',
    p.vendorId ?? p.id
  );
  expect(vendor);
  if (op === 'W056') return { keywordId: await keyword(run, p.id, p.keyword, 'ALIAS') };
  if (op === 'W057') {
    expect(
      (await run('DELETE FROM vendor_keyword WHERE vendor_id=? AND keyword_id=?', p.vendorId, p.id))
        .affectedRows === 1
    );
    return { deleted: true };
  }
  expect(op === 'W058');
  const next = { ...vendor, ...p };
  await run(
    'UPDATE vendor_master SET primary_email=?,phone=?,channel_nickname=?,memo=?,address=? WHERE vendor_id=?',
    next.primaryEmail,
    next.phone,
    next.channelNickname,
    next.memo,
    next.address,
    p.id
  );
  return { vendorId: p.id };
}
