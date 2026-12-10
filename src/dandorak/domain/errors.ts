/** Internal domain errors. No SQL, token, phone or submitted values in messages. */
export class DomainError extends Error {
  constructor(readonly code: 'BUSINESS_VALIDATION' | 'FORBIDDEN' | 'CONFLICT' | 'CONTRACT_UNRESOLVED',
    readonly status: 422 | 403 | 409 | 503) {
    super(code);
  }
}
export function requireRule(condition: boolean): asserts condition {
  if (!condition) throw new DomainError('BUSINESS_VALIDATION', 422);
}
