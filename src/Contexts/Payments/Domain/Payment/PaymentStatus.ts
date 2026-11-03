/**
 * What a booking's total is to its traveller (ADR 32, ADR 33): `due` until it is paid, `pending` while a payment is under way at the
 * provider, `requires_action` while the provider holds it for the traveller to act at its action url, `paid` once the provider said so.
 * `declared` is a total the host says was paid directly, in cash or by a transfer OpenStay never saw (feature 36): it is never verified,
 * and no payout or provider refund follows from it. The provider's word moves it; the booking's own status never does.
 */
export enum PaymentStatus {
  DUE = 'due',
  PENDING = 'pending',
  REQUIRES_ACTION = 'requires_action',
  PAID = 'paid',
  DECLARED = 'declared',
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return Object.values(PaymentStatus).includes(value as PaymentStatus);
}
