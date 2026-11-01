import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';

/** The host of a listing replaces its description: the new one is checked, then saved with what changed. */
export class DescribeListingCommandHandler extends CommandHandler<DescribeListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: DescribeListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const description = ListingDescription.from(event.payload);
    if (description.isFailure()) return description;

    const listing = loaded.data;
    const changed = listing.describe(description.data);
    if (changed.isFailure()) return changed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
