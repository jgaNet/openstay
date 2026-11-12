/** What a receipt is for: a payment that succeeded, or a refund that succeeded (feature 46). */
export type ReceiptKind = 'payment' | 'refund';

/** A receipt as a traveller lists it, the most recent first. `amount` is in cents, positive for a refund too; `at` is when the provider made the movement. */
export interface ReceiptView {
  number: number;
  kind: ReceiptKind;
  bookingId: string;
  amount: number;
  /** The currency of the amount: the booking's payment's, ISO 4217 (ADR 86). */
  currency: string;
  at: string;
}
