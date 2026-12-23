import { Id, IResult, Result } from '@Architecture/Domain';

import { QuotedListing } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteStay } from '@Contexts/Booking/Domain/Quote/QuoteStay';

import { Hold } from './Hold';
import { TooManyHolds } from './HoldExceptions';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

/** A traveller holds at most this many stays at a time: a hold on its own is one, a group of holds is one (the group-holds storm). */
export const MAX_RUNNING_HOLDS = 3;

/**
 * The limit on a traveller's holds, a rule about the collection: a new hold, or a new group of holds, is placed only while the
 * traveller holds fewer than three stays still running, a group counted as one stay. It is checked, then written: two holds placed
 * at the same instant are counted one after the other, the repository's count holding the traveller's stays until the hold is
 * saved (ADR 217), where ADR 23 had accepted that both might pass.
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

    const admitted = await this.admitsAnotherStay(args.traveller, args.at);
    if (admitted.isFailure()) return admitted;
    return hold;
  }

  /** Whether the traveller may hold one more stay at `at`: refused with TooManyHolds once three stays still run. */
  async admitsAnotherStay(traveller: Id, at: Date): Promise<IResult<undefined>> {
    const running = await this.holds.countRunningStaysByTraveller(traveller.value, at);
    if (running >= MAX_RUNNING_HOLDS) return Result.fail(new TooManyHolds(MAX_RUNNING_HOLDS));
    return Result.ok();
  }
}
