import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { NotAHost } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';

/**
 * A signed-in account that is a host drafts a listing: its description is checked, and the draft is
 * saved with its creation recorded in the same transaction. Answers the new listing's id.
 */
export class DraftListingCommandHandler extends CommandHandler<DraftListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute(event: DraftListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const description = ListingDescription.from(event.payload);
    if (description.isFailure()) return description;

    const listing = Listing.create({ hostId: caller.data.value, description: description.data });
    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok({ id: listing.id.value });
  }
}
