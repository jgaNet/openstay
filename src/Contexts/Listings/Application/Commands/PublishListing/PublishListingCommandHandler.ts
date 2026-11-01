import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/** A host publishes a listing: travellers can then find and book it. */
export class PublishListingCommandHandler extends CommandHandler<PublishListingCommandEvent> {
  constructor(private listings: IListings) {
    super();
  }

  async execute({ payload }: PublishListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.load(payload.listingId);
    if (!listing || !isSeenBy(listing, caller.data.value)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const published = listing.publish({ actorId: caller.data.value });
    if (published.isFailure()) return published;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);

    return Result.ok();
  }
}
