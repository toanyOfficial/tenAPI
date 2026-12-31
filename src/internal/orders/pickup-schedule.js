// Adapted from dandorak_web e8514ac, lib/pickup-schedule.ts
const EMPTY_SCHEDULE = { pickupScheduleType: null, pickupReadyAt: null };
const PickupScheduleError = class extends Error {};
const timeMinutes = (value) => {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
};
const dateDay = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1000-01-01') return null;
  const day = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === value ? day / 864e5 : null;
};
const normalizePickupDateTime = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::00)?$/.test(value)) return null;
  const normalized = value.replace(' ', 'T').slice(0, 16);
  return dateDay(normalized.slice(0, 10)) !== null && timeMinutes(normalized.slice(11)) !== null
    ? normalized
    : null;
};
function normalizeAdminPickupSchedule(required, input) {
  if (!required) return { ...EMPTY_SCHEDULE };
  if (input.pickupScheduleType === void 0 && input.pickupReadyAt === void 0) return void 0;
  if (input.pickupScheduleType === 'next_morning')
    return { pickupScheduleType: 'next_morning', pickupReadyAt: null };
  if (input.pickupScheduleType === null && input.pickupReadyAt == null) return { ...EMPTY_SCHEDULE };
  if (input.pickupScheduleType === 'timed') {
    const pickupReadyAt = normalizePickupDateTime(input.pickupReadyAt);
    if (pickupReadyAt) return { pickupScheduleType: 'timed', pickupReadyAt };
  }
  throw new PickupScheduleError('수거 일정의 날짜와 시간을 확인해주세요.');
}
export { normalizeAdminPickupSchedule };
