import { sql, eq, and } from 'drizzle-orm';
import { dandorakOrderHeader, dandorakOrderDetail } from './schema.js';
import { db } from './context.js';

const normalizeBase = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
const normalizePhoneValue = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) {
    return '';
  }
  if (digits.startsWith('82') && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  return digits;
};
const normalizeDateValue = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) {
    return '';
  }
  const noSpace = raw.replace(/\s+/g, '');
  const dotTokens = noSpace
    .split('.')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  if (dotTokens.length >= 3) {
    const [year, month, day] = dotTokens;
    if (/^\d{4}$/.test(year) && /^\d{1,2}$/.test(month) && /^\d{1,2}$/.test(day)) {
      return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }
  }
  const isoMatch = raw.match(/(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  const parsedDate = new Date(raw);
  if (!Number.isNaN(parsedDate.getTime())) {
    const year = parsedDate.getUTCFullYear();
    const month = String(parsedDate.getUTCMonth() + 1).padStart(2, '0');
    const day = String(parsedDate.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return '';
};
const normalizeTimeValue = (value) => {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase();
  if (!raw) {
    return '';
  }
  const compactDigits = raw.replace(/\D/g, '');
  if (/^\d{4}$/.test(compactDigits)) {
    const hour = Number(compactDigits.slice(0, 2));
    const minute = Number(compactDigits.slice(2, 4));
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }
  const meridiemMatch = raw.match(/(오전|am|오후|pm)?\s*(\d{1,2})[:시h\s]?(\d{1,2})?/i);
  if (meridiemMatch) {
    const marker = meridiemMatch[1] ?? '';
    let hour = Number(meridiemMatch[2]);
    const minute = Number(meridiemMatch[3] ?? '0');
    if (minute < 0 || minute > 59 || hour < 0 || hour > 23) {
      return '';
    }
    if (/오후|pm/i.test(marker) && hour < 12) {
      hour += 12;
    }
    if (/오전|am/i.test(marker) && hour === 12) {
      hour = 0;
    }
    if (hour >= 0 && hour <= 23) {
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    }
  }
  const parsed = new Date(`2000-01-01T${raw}`);
  if (!Number.isNaN(parsed.getTime())) {
    const hours = String(parsed.getHours()).padStart(2, '0');
    const minutes = String(parsed.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }
  return '';
};
const toSortMinute = (time) => {
  if (!time) {
    return Number.MAX_SAFE_INTEGER;
  }
  const [hourToken, minuteToken] = time.split(':');
  const hour = Number(hourToken);
  const minute = Number(minuteToken);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return Number.MAX_SAFE_INTEGER;
  }
  return hour * 60 + minute;
};
async function fetchInternalDbData(date) {
  const normalizedTargetDate = normalizeDateValue(date);
  if (!normalizedTargetDate) {
    throw new Error('유효한 날짜를 선택해 주세요.');
  }
  const rows = await db
    .select({
      id: dandorakOrderHeader.id,
      orderDate: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%Y-%m-%d')`,
      orderTime: sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H:%i')`,
      phone: dandorakOrderHeader.phone,
      title: dandorakOrderHeader.title,
      address: sql`coalesce(${dandorakOrderHeader.roadaddress}, ${dandorakOrderHeader.address}, '')`,
      deliveryLocation: dandorakOrderHeader.detailedaddress,
      remarks: dandorakOrderHeader.remarks,
      items: sql`group_concat(concat(${dandorakOrderDetail.menuName}, 'x', ${dandorakOrderDetail.quantity}) order by ${dandorakOrderDetail.id} separator ', ')`
    })
    .from(dandorakOrderHeader)
    .leftJoin(dandorakOrderDetail, eq(dandorakOrderDetail.headerId, dandorakOrderHeader.id))
    .where(
      and(
        eq(dandorakOrderHeader.cancelYn, 0),
        sql`date(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00')) = ${normalizedTargetDate}`
      )
    )
    .groupBy(dandorakOrderHeader.id)
    .orderBy(
      sql`date_format(convert_tz(${dandorakOrderHeader.orderDate}, '+00:00', '+09:00'), '%H:%i')`,
      dandorakOrderHeader.phone,
      dandorakOrderHeader.id
    );
  return rows.map((row, index) => {
    const original = {
      date: row.orderDate,
      time: row.orderTime,
      phone: row.phone,
      title: row.title,
      address: row.address,
      deliveryLocation: row.deliveryLocation,
      remarks: row.remarks,
      items: row.items
    };
    return normalizeRecord(
      {
        source: 'db',
        recordId: row.id,
        rowNo: index + 1,
        original
      },
      `db-id-${row.id}`
    );
  });
}
function normalizeRecord(row, keyFallback = '') {
  const normalized = {
    date: normalizeDateValue(row.original.date),
    time: normalizeTimeValue(row.original.time),
    phone: normalizePhoneValue(row.original.phone),
    title: normalizeBase(row.original.title),
    address: normalizeBase(row.original.address),
    deliveryLocation: normalizeBase(row.original.deliveryLocation),
    remarks: normalizeBase(row.original.remarks),
    items: normalizeBase(row.original.items)
  };
  const key = `${normalized.time}|${normalized.phone || keyFallback || `row-${row.rowNo}`}`;
  return {
    source: row.source,
    recordId: row.recordId,
    rowNo: row.rowNo,
    original: row.original,
    normalized,
    key,
    sortMinute: toSortMinute(normalized.time)
  };
}

export { fetchInternalDbData, normalizeRecord };
