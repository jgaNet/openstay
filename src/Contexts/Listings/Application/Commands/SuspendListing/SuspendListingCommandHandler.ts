import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** A host suspends a published listing; its state is the aggregate's rule, and a listing its caller cannot see does not exist. */
export class SuspendListingCommandHandler extends CommandHandler<SuspendListingCommandEvent> {
  constructor(private listings: IListings) {
    super();
  }

  async execute({ payload }: SuspendListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, caller.data.value)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const suspended = listing.suspend({ actorId: caller.data.value });
    if (suspended.isFailure()) return suspended;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
