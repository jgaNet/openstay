import { IResult } from '@Architecture/Domain';

import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';

/** The holds as aggregates, and the one fact the limit on holds needs about them. */
export interface IHoldRepository {
  findById(id: string): Promise<Hold | null>;
  /** How many holds of the traveller are still running at `at`: neither released, nor used, nor past their time. */
  countRunningByTraveller(travellerId: string, at: Date): Promise<number>;
  /** The traveller's holds at the listing still running at `at`: the ones a booking of theirs there may use up. */
  findRunningByTravellerAndListing(travellerId: string, listingId: string, at: Date): Promise<Hold[]>;
  /** Every hold of the traveller still running at `at`, at every listing: what closing their account releases (ADR 52). */
  findRunningByTraveller(travellerId: string, at: Date): Promise<Hold[]>;
  save(hold: Hold): Promise<IResult<undefined>>;
}
