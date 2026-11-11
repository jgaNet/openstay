import { IResult } from '@Architecture/Domain';

import { Claim } from '@Contexts/Support/Domain/Claim/Claim';

/**
 * Loads and saves claims. It answers the one fact a rule needs about the collection: whether a booking has a claim not yet decided. It
 * never hands out an identity; a claim's id is born when the claim is opened.
 */
export interface IClaimRepository {
  findById(id: string): Promise<Claim | null>;
  /** The booking's claim that is open or answered, or null when it has none. */
  findUndecidedByBooking(bookingId: string): Promise<Claim | null>;
  /** Saves the claim at the version it was read at; a claim changed since is a ConcurrencyConflict. */
  save(claim: Claim): Promise<IResult<undefined>>;
}
