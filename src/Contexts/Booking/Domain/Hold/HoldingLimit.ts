import { Id, IResult, Result } from '@Architecture/Domain';

import { QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Hold } from './Hold';
import { TooManyHolds } from './HoldExceptions';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

/** A traveller holds at most this many stays at a time. */
export const MAX_RUNNING_HOLDS = 3;

/**
 * The limit on a traveller's holds, a rule about the collection: a new hold is placed only while the traveller has fewer
 * than three still running. It is checked, then written: two holds placed at the same instant may both pass, a window
 * accepted when the feature was decided (ADR 23).
 */
export class HoldingLimit {
  constructor(private readonly holds: IHoldRepository) {}

  async place(args: {
    listing: QuotedListing;
    traveller: Id;
    stay: QuoteStay;
    nightsFree: boolean;
    ttlSeconds: number;
    at: Date;
  }): Promise<IResult<Hold>> {
    const hold = Hold.place(args);
    if (hold.isFailure()) return hold;

    const running = await this.holds.countRunningByTraveller(args.traveller.value, args.at);
    if (running >= MAX_RUNNING_HOLDS) return Result.fail(new TooManyHolds(MAX_RUNNING_HOLDS));
    return hold;
  }
}
