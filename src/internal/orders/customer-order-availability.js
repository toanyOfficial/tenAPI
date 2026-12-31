// Adapted from dandorak_web e8514ac, lib/customer-order-availability.ts
import { db } from './db.js';
import { fetchDistrictPolicy } from '../queries/customer-district-policy.js';
import {
  getOrderTimeBucket,
  readOrderAvailability,
  refreshOrderAvailability
} from './order-availability-sync.js';
const roundAmount = (value) => Math.ceil(value / 1e3) * 1e3;
const BUSY_MINIMUM_MULTIPLIER = 1.5;
async function calculateOrderAvailability(
  { date, time, province, district },
  mode = 'refresh',
  executor = db,
  locking = false
) {
  const bucket = getOrderTimeBucket(time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !bucket) {
    throw new Error('INVALID_DATE_TIME');
  }
  const policy = await fetchDistrictPolicy(province, district, executor, locking);
  const { status, isManual, orderCount, orderAmount, totalQuantity } =
    mode === 'read_only'
      ? await readOrderAvailability(executor, { date, bucket })
      : await db.transaction((tx) => refreshOrderAvailability(tx, { date, bucket }));
  const isClosed = status === 'closed';
  const isBusy = status === 'busy';
  const seasonalMultiplier = 1;
  const congestionMultiplier = isBusy ? BUSY_MINIMUM_MULTIPLIER : 1;
  const baseMinimumOrderAmount = policy?.minimumOrderAmount ?? null;
  const minimumOrderAmount =
    isClosed || baseMinimumOrderAmount == null
      ? null
      : roundAmount(baseMinimumOrderAmount * congestionMultiplier);
  const bucketLabel = bucket === 'lunch' ? '점심시간대(10:00~15:00 미만)' : '오후시간대(15:00~19:00 미만)';
  const reasons = [...(policy ? [] : ['지역 최소주문금액 정책이 없습니다.'])];
  if (isManual) {
    const manualReason = {
      smooth: '수동 설정으로 원활, 혼잡 배율 1배 적용',
      busy: '수동 설정으로 혼잡 1.5배 적용',
      closed: '수동 설정으로 마감'
    };
    reasons.push(`${bucketLabel} ${manualReason[status]}`);
  } else if (isClosed) {
    reasons.push(`${bucketLabel} 배달건수 15건 이상으로 마감`);
  } else if (isBusy) {
    reasons.push(`${bucketLabel} 배달건수 10건 이상으로 혼잡 1.5배 적용`);
  }
  return {
    date,
    time,
    bucket,
    province,
    district,
    baseMinimumOrderAmount,
    minimumOrderAmount,
    deliveryFee: policy?.deliveryFee ?? null,
    status,
    orderCount,
    orderAmount,
    totalQuantity,
    seasonalMultiplier,
    congestionMultiplier,
    closed: isClosed,
    reasons
  };
}
export { calculateOrderAvailability };
