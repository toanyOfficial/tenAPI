import session from 'express-session';

/** One process only; restart logs everyone out. No DB schema or persistent secret files. */
export class ConsoleSessionStore extends session.Store {
  private readonly records = new Map<string, { value: session.SessionData; touched: number }>();
  private readonly idleMs = 30 * 60 * 1000;
  get(sid: string, callback: (error: unknown, value?: session.SessionData | null) => void): void {
    const record = this.records.get(sid);
    if (record && Date.now() - record.touched < this.idleMs) callback(null, structuredClone(record.value));
    else { this.records.delete(sid); callback(null, null); }
  }
  set(sid: string, value: session.SessionData, callback?: (error?: unknown) => void): void {
    this.prune();
    // Bound memory even when unauthenticated clients continuously request login forms.
    if (!this.records.has(sid) && this.records.size >= 2000) this.records.delete(this.records.keys().next().value!);
    this.records.set(sid, { value: structuredClone(value), touched: Date.now() });
    callback?.();
  }
  override touch(sid: string, _value: session.SessionData, callback?: () => void): void {
    const record = this.records.get(sid);
    if (record) record.touched = Date.now();
    callback?.();
  }
  destroy(sid: string, callback?: () => void): void { this.records.delete(sid); callback?.(); }
  private prune(): void {
    for (const [sid, record] of this.records) if (Date.now() - record.touched >= this.idleMs) this.records.delete(sid);
  }
}
