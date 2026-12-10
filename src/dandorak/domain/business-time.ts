import { requireRule } from './errors';
/** Customer/counselling admission policy belongs to the calling service per the workbook.
 * Export this helper for contract tests; it is NOT an invented API-side login/approval policy.
 */
export function previousDayCutoff(orderDate: string): Date {
  requireRule(/^\d{4}-\d{2}-\d{2}$/.test(orderDate));
  const start = new Date(`${orderDate}T00:00:00+09:00`);
  requireRule(Number.isFinite(start.getTime()));
  requireRule(new Date(start.getTime() + 9 * 3600000).toISOString().slice(0, 10) === orderDate);
  return new Date(start.getTime() - 9 * 3600000); // previous day 15:00 KST
}
export function withinCustomerOrderWindow(orderDate: string, now: Date): boolean {
  requireRule(Number.isFinite(now.getTime()));
  return now.getTime() <= previousDayCutoff(orderDate).getTime();
}
export function seoulDateTime(now: Date): { date: string; minutes: number } {
  requireRule(Number.isFinite(now.getTime()));
  const shifted = new Date(now.getTime() + 9 * 3600000);
  return { date: shifted.toISOString().slice(0, 10), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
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
