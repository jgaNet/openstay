import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';

/** The listing decides whether the caller is its host and whether its state allows it. */
export class DescribeListingCommandHandler extends CommandHandler<DescribeListingCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute({ payload }: DescribeListingCommandEvent, context: ExecutionContext): Promise<IResult<void>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const { listingId, ...description } = payload;
    const listing = await this.listings.findById(listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found', { listingId }));

    const changed = listing.describe(description, caller.data);
    if (changed.isFailure()) return changed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
