/**
 * What a booking's total is to its traveller (ADR 32): `due` until it is paid, `pending` while a payment is under way at the
 * provider, `paid` once the provider said so. The provider's word moves it; the booking's own status never does.
 */
export enum PaymentStatus {
  DUE = 'due',
  PENDING = 'pending',
  PAID = 'paid',
}

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return Object.values(PaymentStatus).includes(value as PaymentStatus);
}
