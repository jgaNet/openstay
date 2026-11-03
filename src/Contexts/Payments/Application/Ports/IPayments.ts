import { IResult } from '@Architecture/Domain';

import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

/** The payments as the write side needs them, loaded at the version they were stored at (ADR 8). A booking owes one payment. */
export interface IPayments {
  /** The payment the booking owes, or null when none is owed. */
  loadForBooking(bookingId: string): Promise<Payment | null>;
  /** Stores a new payment, or saves one over the version it was read at; refused as a concurrency conflict otherwise. */
  save(payment: Payment): Promise<IResult<unknown>>;
  /** The payments with a refund owed and not yet accepted by the provider, oldest first (ADR 34, ADR 36). */
  findOwedRefunds(): Promise<Payment[]>;
}
