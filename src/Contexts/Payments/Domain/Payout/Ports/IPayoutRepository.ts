import { IResult } from '@Architecture/Domain';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * Loads and saves payouts. A booking has one payout: a second one for the same booking is a concurrency conflict, so that of two
 * openings only the first is stored and the other, re-run, finds it (docs/adr/0035-payouts-once-per-booking.md).
 */
export interface IPayoutRepository {
  /** The payout of this booking, or undefined when it has none yet. */
  findByBooking(bookingId: string): Promise<Payout | undefined>;
  /** The payouts owed: opened, and not yet taken by the provider (or owed again after a failure). */
  findOwed(): Promise<Payout[]>;
  /** Stores the payout: added at its first save, then changed at the version + 1. A stale version is a ConcurrencyConflict. */
  save(payout: Payout): Promise<IResult<unknown>>;
}
