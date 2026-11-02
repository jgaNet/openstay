/**
 * A booking's payment as its traveller and host read it (ADR 32): `due` for the booking's total until it is paid, `pending` while a
 * payment is under way at the provider, `paid` once the provider said so. `fee` is what the provider charged for that payment, given
 * as it gave it, and is 0 until it is paid.
 */
export interface BookingPayment {
  status: 'due' | 'pending' | 'paid';
  amount: number;
  fee: number;
}
