import { InputError, requireValue as check } from '../input.js';

export class Problem extends InputError {
  constructor(status, code, details) {
    super(status);
    this.code = code;
    this.details = details;
  }
}
export function expect(ok, code = 'NOT_FOUND', status = 404, details) {
  if (!ok) throw new Problem(status, code, details);
}
const issuer = 'phone channelNickname primaryEmail memo address';
const contracts = {
  36: 'ingredient_id',
  37: 'ingredient_id unit_name to_base_unit',
  38: 'unit_name to_base_unit',
  39: '',
  40: 'keyword',
  41: 'name base_unit unit_type',
  42: 'name base_unit unit_type',
  43: '',
  44: 'startDate endDate',
  45: 'price quantity unit',
  46: 'dandorak_item_id',
  47: 'dandorak_item_id yield_qty',
  48: 'yield_qty',
  49: 'ingredient_id input_qty input_unit',
  50: 'ingredient_id input_qty input_unit',
  51: '',
  52: '',
  53: 'role',
  54: 'keyword limit',
  55: '',
  56: 'keyword',
  57: 'vendorId',
  58: issuer,
  59: issuer + ' officialName businessNo uniqueNo representativeName'
};
const optional = new Set(['primaryEmail', 'memo', 'address', 'businessNo', 'uniqueNo', 'representativeName']);
const max = {
  channelNickname: 20,
  phone: 32,
  address: 500,
  memo: 4000,
  businessNo: 20,
  uniqueNo: 20,
  base_unit: 32,
  unit_name: 32,
  input_unit: 32,
  unit: 32
};
const day = (v) =>
  typeof v === 'string' &&
  /^20\d\d-\d\d-\d\d$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;
const validId = (v) => Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
export function parseResource(route, path, raw) {
  const n = Number(route.id.slice(1)),
    params = route.path.exec(path);
  const input = {};
  if (n === 53) {
    check(day(params[1]));
    input.date = params[1];
  }
  if (params.length > 1) {
    input.id = Number(params.at(-1));
    check(validId(input.id));
  }
  const fields = contracts[n].split(' ').filter(Boolean);
  check(
    raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).every((k) => fields.includes(k))
  );
  for (const k of fields) {
    let v = raw[k];
    if (v === undefined && (route.method === 'PATCH' || [40, 44, 54].includes(n))) continue;
    if (optional.has(k) && v == null) {
      input[k] = null;
      continue;
    }
    if (['ingredient_id', 'dandorak_item_id', 'vendorId', 'limit', 'role'].includes(k)) {
      if (!route.write && /^\d+$/.test(v)) v = Number(v);
      check(validId(v) && (k !== 'role' || v <= 4) && (k !== 'limit' || v <= 300));
    } else if (['to_base_unit', 'price', 'quantity', 'yield_qty', 'input_qty'].includes(k)) {
      check(Number.isFinite(v) && v > 0 && v <= 1e10);
    } else if (k === 'startDate' || k === 'endDate') check(day(v));
    else {
      check(typeof v === 'string');
      v = v.trim();
      check(v.length <= (max[k] ?? 255));
      if (k === 'unit_type') {
        v = v.toUpperCase();
        check(['WEIGHT', 'VOLUME', 'COUNT'].includes(v));
      }
      if (k === 'phone') {
        check(/^[0-9 -]*$/.test(v));
        v = v.replace(/\D/g, '');
        check(!v || /^010\d{8}$/.test(v));
      }
      if (optional.has(k)) v = v || null;
      else check(v || k === 'phone' || k === 'channelNickname' || (!route.write && k === 'keyword'));
    }
    input[k] = v;
  }
  if (n === 44) check(!input.startDate || !input.endDate || input.startDate <= input.endDate);
  if (route.method === 'PATCH') check(Object.keys(raw).length);
  return input;
}
