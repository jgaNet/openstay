import { IResult } from '@Architecture/Domain';

import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';

/** The holds as aggregates, and the facts the limit on holds and the release of a group need about them. */
export interface IHoldRepository {
  findById(id: string): Promise<Hold | null>;
  /**
   * How many stays the traveller holds still running at `at` (neither released, nor used, nor past their time): each hold on its own
   * is one, and the holds of one group are one together (the group-holds storm).
   */
  countRunningStaysByTraveller(travellerId: string, at: Date): Promise<number>;
  /** The holds of the group still running at `at`, by id: the ones releasing a hold of the group releases with it. */
  findRunningByGroup(groupId: string, at: Date): Promise<Hold[]>;
  /** The traveller's holds at the listing still running at `at`: the ones a booking of theirs there may use up. */
  findRunningByTravellerAndListing(travellerId: string, listingId: string, at: Date): Promise<Hold[]>;
  /** Every hold of the traveller still running at `at`, at every listing: what closing their account releases (ADR 52). */
  findRunningByTraveller(travellerId: string, at: Date): Promise<Hold[]>;
  save(hold: Hold): Promise<IResult<undefined>>;
}
