import { IResult } from '@Architecture/Domain';

import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/** The payouts as the write side needs them, loaded at the version they were stored at (ADR 8). A booking has one payout. */
export interface IPayouts {
  /** The payout made for the booking, or null when none was made: a booking is paid out once (ADR 37). */
  loadForBooking(bookingId: string): Promise<Payout | null>;
  /** The payout the provider knows by this id, or null. */
  findByProviderPayout(providerPayoutId: string): Promise<Payout | null>;
  /** Stores a new payout, or saves one over the version it was read at; refused as a concurrency conflict otherwise. */
  save(payout: Payout): Promise<IResult<unknown>>;
}
