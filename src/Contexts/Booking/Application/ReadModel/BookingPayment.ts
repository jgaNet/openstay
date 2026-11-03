/**
 * A booking's payment as its traveller and host read it (ADR 32, ADR 33): `due` for the booking's total until it is paid, `pending` while a
 * payment is under way at the provider, `requires_action` while the traveller must act at `actionUrl`, `paid` once the provider said so.
 * `fee` is what the provider charged for that payment, given as it gave it, and is 0 until it is paid.
 */
export interface BookingPayment {
  status: 'due' | 'pending' | 'requires_action' | 'paid';
  amount: number;
  fee: number;
  actionUrl?: string;
  /** When the payment is due, ISO 8601: Booking's deadline for a confirmed booking, given with the payment (ADR 34). */
  dueBy?: string;
}
