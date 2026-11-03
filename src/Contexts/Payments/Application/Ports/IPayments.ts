import { IResult } from '@Architecture/Domain';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/** The payments as the write side needs them, loaded at the version they were stored at (ADR 8). A booking owes one payment. */
export interface IPayments {
  /** The payment the booking owes, or null when none is owed. */
  loadForBooking(bookingId: string): Promise<Payment | null>;
  /** The payment the provider holds under this id, or null: a dispute names the provider's payment, not the booking (feature 39). */
  loadForProviderPayment(providerPaymentId: string): Promise<Payment | null>;
  /** Stores a new payment, or saves one over the version it was read at; refused as a concurrency conflict otherwise. */
  save(payment: Payment): Promise<IResult<unknown>>;
  /** The payments with a refund owed and not yet accepted by the provider, oldest first (ADR 34, ADR 36). */
  findOwedRefunds(): Promise<Payment[]>;
  /**
   * The paid payments of bookings not lapsed, whose stay began on or before `day` (YYYY-MM-DD), and whose booking has no payout yet,
   * oldest first (ADR 37). Each is a candidate for its host's payout; whether one is made is the sweep's to decide.
   */
  findPayable(day: string): Promise<Payment[]>;
}
