import { DomainError, requireRule } from './errors';
export interface VersionedOrderState {
  version: string;
  cancelled: boolean;
}
export function assertVersion(actual: string, expected: string): void {
  requireRule(Boolean(expected));
  if (actual !== expected) throw new DomainError('CONFLICT', 409);
}
/** Explicit commands, not toggle. Aggregate refresh is required only for a state change. */
export function changeCancellation(
  current: VersionedOrderState,
  command: 'CANCEL' | 'RESTORE',
  expectedVersion: string,
  isAdministrator: boolean
): { cancelled: boolean; refreshAvailability: boolean; sendCancellation: boolean } {
  assertVersion(current.version, expectedVersion);
  requireRule(command === 'CANCEL' || command === 'RESTORE');
  if (command === 'RESTORE' && !isAdministrator) throw new DomainError('FORBIDDEN', 403);
  const cancelled = command === 'CANCEL';
  const changed = cancelled !== current.cancelled;
  return { cancelled, refreshAvailability: changed, sendCancellation: cancelled && changed };
}
export function assertAbortable(state: 'PENDING' | 'COMMITTED' | 'ABORTED'): void {
  if (state === 'COMMITTED') throw new DomainError('CONFLICT', 409);
}
export interface PublicMenuCandidate {
  categoryId: number;
}
/** v2: image files are owned by calling projects; only category range is an API rule. */
export function isPublicMenuCandidate(item: PublicMenuCandidate): boolean {
  return Number.isInteger(item.categoryId) && item.categoryId >= 1 && item.categoryId <= 9;
}
/** Access decisions must be produced by auth + DB ownership checks, never DTO flags. */
export function assertReadAccess(decision: {
  serviceScopeAllowed: boolean;
  roleAllowed: boolean;
  ownsObject: boolean;
  canReadOthers: boolean;
}): void {
  if (
    !decision.serviceScopeAllowed ||
    !decision.roleAllowed ||
    !(decision.ownsObject || decision.canReadOthers)
  ) {
    throw new DomainError('FORBIDDEN', 403);
  }
}
