import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** A host archives a listing: from any state, and for good. A listing its caller cannot see does not exist. */
export class ArchiveListingCommandHandler extends CommandHandler<ArchiveListingCommandEvent> {
  constructor(private listings: IListings) {
    super();
  }

  async execute({ payload }: ArchiveListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, caller.data.value)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const archived = listing.archive({ actorId: caller.data.value });
    if (archived.isFailure()) return archived;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
