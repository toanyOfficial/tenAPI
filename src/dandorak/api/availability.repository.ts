import {
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SqlSession } from '../../database/mysql';
import { BusinessRepository } from './repository';
export function orderSlot(utc: string): { date: string; bucket: 'lunch' | 'afternoon' } | null {
  const local = new Date(new Date(utc.replace(' ', 'T') + 'Z').getTime() + 9 * 3600000);
  if (!Number.isFinite(local.getTime())) return null;
  const hour = local.getUTCHours();
  if (hour < 10 || hour >= 19) return null;
  return { date: local.toISOString().slice(0, 10), bucket: hour < 15 ? 'lunch' : 'afternoon' };
}
@Injectable()
export class AvailabilityRepository {
  constructor(private readonly repo: BusinessRepository) {}
  async read(date: string, bucket: 'lunch' | 'afternoon', session?: SqlSession) {
    const start = bucket === 'lunch' ? '10:00:00' : '15:00:00';
    const end = bucket === 'lunch' ? '15:00:00' : '19:00:00';
    const row = await this.repo.one(
      'SELECT COUNT(DISTINCT h.id) AS orderCount,CAST(COALESCE(SUM(COALESCE(d.quantity,0)*COALESCE(d.unit_price,0)),0) AS CHAR) AS orderAmount,CAST(COALESCE(SUM(COALESCE(d.quantity,0)),0) AS CHAR) AS totalQuantity ' +
        "FROM dandorak_order_header h LEFT JOIN dandorak_order_detail d ON d.header_id=h.id WHERE h.cancel_yn=0 AND h.order_date>=CONVERT_TZ(CONCAT(?, ' ', ?),'+09:00','+00:00') AND h.order_date<CONVERT_TZ(CONCAT(?, ' ', ?),'+09:00','+00:00')",
      [date, start, date, end],
      session
    );
    const stored = (
      await this.repo.rows(
        'SELECT status,manual_yn FROM order_availability WHERE order_date=? AND time_slot=?',
        [date, bucket],
        session
      )
    )[0];
    if (
      stored &&
      (!['smooth', 'busy', 'closed'].includes(String(stored.status)) ||
        ![0, 1].includes(Number(stored.manual_yn)))
    )
      throw new ServiceUnavailableException();
    const count = Number(row.orderCount);
    return {
      date,
      bucket,
      orderCount: count,
      orderAmount: String(row.orderAmount),
      totalQuantity: String(row.totalQuantity),
      isManual: stored?.manual_yn === 1,
      status:
        stored?.manual_yn === 1
          ? String(stored.status)
          : count >= 15
            ? 'closed'
            : count >= 10
              ? 'busy'
              : 'smooth',
    };
  }
  async lockSlots(slots: Array<{ date: string; bucket: string }>, session: SqlSession) {
    const sorted = [...new Map(slots.map((x) => [x.date + '|' + x.bucket, x])).values()].sort(
      (a, b) => (a.date + a.bucket).localeCompare(b.date + b.bucket)
    );
    for (const slot of sorted) {
      await this.repo.rows(
        "INSERT INTO order_availability (order_date,time_slot,status,manual_yn,created_by,updated_by) VALUES (?,?,'smooth',0,'tenAPI','tenAPI') ON DUPLICATE KEY UPDATE order_date=order_date",
        [slot.date, slot.bucket],
        session
      );
      await this.repo.rows(
        'SELECT status FROM order_availability WHERE order_date=? AND time_slot=? FOR UPDATE',
        [slot.date, slot.bucket],
        session
      );
    }
  }
  async refresh(slot: { date: string; bucket: 'lunch' | 'afternoon' }, session: SqlSession) {
    const totals = await this.read(slot.date, slot.bucket, session);
    await this.repo.rows(
      "UPDATE order_availability SET status=IF(manual_yn=0,?,status),updated_by=IF(manual_yn=0,'tenAPI',updated_by),updated_at=IF(manual_yn=0,CURRENT_TIMESTAMP,updated_at) WHERE order_date=? AND time_slot=?",
      [totals.status, slot.date, slot.bucket],
      session
    );
    return totals;
  }
}
