import { requireRule } from './errors';
export function seoulDateTime(now: Date): { date: string; minutes: number } {
  requireRule(Number.isFinite(now.getTime()));
  const shifted = new Date(now.getTime() + 9 * 3600000);
  return {
    date: shifted.toISOString().slice(0, 10),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}
export function dailyPaymentReminderDue(now: Date): boolean {
  return seoulDateTime(now).minutes >= 11 * 60 + 30;
}
export function nextDayOrderReminderDue(now: Date): boolean {
  return seoulDateTime(now).minutes >= 15 * 60;
}
export function recentPaymentRequest(requestedAt: Date, now: Date): boolean {
  requireRule(Number.isFinite(requestedAt.getTime()) && Number.isFinite(now.getTime()));
  const elapsed = now.getTime() - requestedAt.getTime();
  return elapsed >= 0 && elapsed <= 10 * 60000;
}
