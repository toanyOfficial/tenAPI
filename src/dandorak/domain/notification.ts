/** Repository port only. No worker starts or sends messages without an approved DB/provider contract. */
export interface OrderNotification {
  key: string; orderId: string; kind: 'ORDER_ACCEPTED' | 'ORDER_CANCELLED';
}
export interface OutboxTransaction {
  /** Must participate in the order transaction; a unique event key prevents duplicate enqueue. */
  enqueueOnce(event: OrderNotification): Promise<void>;
}
export interface OutboxLease {
  event: OrderNotification; leaseToken: string;
}
export interface OutboxStore {
  /** Claim only committed, retry-due records; competing workers need DB locks/fencing. */
  claim(): Promise<OutboxLease | undefined>;
  delivered(key: string, leaseToken: string): Promise<void>;
  retry(key: string, leaseToken: string): Promise<void>;
}
export interface IdempotentNotificationProvider {
  /** Provider must honor this event key for retries, including crash-after-send-before-ack.
   * If real SMS/FCM provider cannot do so, delivery is at-least-once; do not claim exactly-once.
   */
  sendOnce(event: OrderNotification): Promise<void>;
}
export class NotificationDispatcher {
  constructor(private readonly store: OutboxStore, private readonly provider: IdempotentNotificationProvider) {}
  async dispatchOne(): Promise<'idle' | 'delivered' | 'retry'> {
    const lease = await this.store.claim();
    if (!lease) return 'idle';
    try {
      await this.provider.sendOnce(lease.event);
      await this.store.delivered(lease.event.key, lease.leaseToken);
      return 'delivered';
    } catch {
      // Adapter records only safe classifications; never raw provider bodies/tokens/phone numbers.
      await this.store.retry(lease.event.key, lease.leaseToken);
      return 'retry';
    }
  }
}
