const PHONE_DIGITS_REGEX = /^\d{8,11}$/;
const normalizePhoneForSave = (phone) => phone.replaceAll('-', '').replace(/\s+/g, '');

export { PHONE_DIGITS_REGEX, normalizePhoneForSave };
