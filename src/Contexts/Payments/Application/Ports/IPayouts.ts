import { IResult } from '@Architecture/Domain';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * The payouts as the write side needs them, loaded at the version they were stored at (ADR 8). A booking has one live payout at a time: a
 * failed payout gives way to a new one (ADR 38).
 */
export interface IPayouts {
  /** The live payout made for the booking (pending or paid), or null when none is live: a booking is paid out once at a time (ADR 37, 38). */
  loadLiveForBooking(bookingId: string): Promise<Payout | null>;
  /** How many payouts were made for the booking, failed ones included: the attempt the next payout is.  */
  attemptsForBooking(bookingId: string): Promise<number>;
  /** The payout the provider knows by this id, or null. */
  findByProviderPayout(providerPayoutId: string): Promise<Payout | null>;
  /** Stores a new payout, or saves one over the version it was read at; refused as a concurrency conflict otherwise. */
  save(payout: Payout): Promise<IResult<unknown>>;
}
