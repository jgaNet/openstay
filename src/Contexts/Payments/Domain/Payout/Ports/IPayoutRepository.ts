import { IResult } from '@Architecture/Domain';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * Loads and saves payouts. A booking is in one live payout at most (one not failed): a second live one for the same booking is a concurrency conflict, so that of two
 * openings only the first is stored and the other, re-run, finds it (docs/adr/0035-payouts-once-per-booking.md).
 */
export interface IPayoutRepository {
  /** The live payout (not failed) that pays this booking, or undefined when it has none. */
  findLiveByBooking(bookingId: string): Promise<Payout | undefined>;
  /** The live payout the provider knows by this reference (a booking's id, or a payout's own id), or undefined. */
  findLiveByReference(reference: string): Promise<Payout | undefined>;
  /** How many payouts that paid this booking the provider failed. */
  countFailedByBooking(bookingId: string): Promise<number>;
  /** The payouts owed: opened, and not yet taken by the provider. */
  findOwed(): Promise<Payout[]>;
  /** Stores the payout: added at its first save, then changed at the version + 1. A stale version is a ConcurrencyConflict. */
  save(payout: Payout): Promise<IResult<unknown>>;
}
