import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';

/** The listing decides whether the caller is its host and whether its state allows it. */
export class PublishListingCommandHandler extends CommandHandler<PublishListingCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute({ payload }: PublishListingCommandEvent, context: ExecutionContext): Promise<IResult<void>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found', payload));

    const changed = listing.publish(caller.data);
    if (changed.isFailure()) return changed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
