import { normalizePhoneForSave, PHONE_DIGITS_REGEX } from './phone.js';

const duplicateOrderPhone = (phone) => {
  const normalized = normalizePhoneForSave(phone);
  return PHONE_DIGITS_REGEX.test(normalized) ? normalized : null;
};
const isDuplicateOrderDate = (date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
};

export { duplicateOrderPhone, isDuplicateOrderDate };
