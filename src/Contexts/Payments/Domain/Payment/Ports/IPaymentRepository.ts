import { IResult } from '@Architecture/Domain';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/**
 * Loads and saves payments. A booking has one payment: a second one for the same booking is a concurrency conflict, so that
 * of two openings only the first is stored and the other, re-run, finds it. A provider's payment id is one payment's alone.
 */
export interface IPaymentRepository {
  /** The payment of this booking, or undefined when it owes none. */
  findByBooking(bookingId: string): Promise<Payment | undefined>;
  /** The payment the provider knows under this id, or undefined. */
  findByProviderPayment(providerPaymentId: string): Promise<Payment | undefined>;
  /** The payments whose refund is owed, whole, and not yet asked of the provider. */
  findRefundsOwed(): Promise<Payment[]>;
  /**
   * The paid payments whose booking's check-in has begun by `day` (a UTC date, YYYY-MM-DD) and that have no payout yet: what the
   * payouts sweep looks at (docs/adr/0035-payouts-once-per-booking.md).
   */
  findPaidCheckedInBy(day: string): Promise<Payment[]>;
  /** Stores the payment: added at its first save, then changed at the version + 1. A stale version is a ConcurrencyConflict. */
  save(payment: Payment): Promise<IResult<unknown>>;
}
