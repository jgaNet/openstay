import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetStayLimitsCommandEvent } from '@Contexts/Listings/Application/Commands/SetStayLimits/SetStayLimitsCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { StayLimits } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** A host sets the shortest and the longest stay of a listing; a listing its caller cannot see does not exist. */
export class SetStayLimitsCommandHandler extends CommandHandler<SetStayLimitsCommandEvent> {
  constructor(private listings: IListings) {
    super();
  }

  async execute({ payload }: SetStayLimitsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, caller.data.value)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const limits = StayLimits.create({ minNights: payload.minNights, maxNights: payload.maxNights });
    if (limits.isFailure()) return limits;

    const set = listing.setStayLimits({ actorId: caller.data.value, limits: limits.data });
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
