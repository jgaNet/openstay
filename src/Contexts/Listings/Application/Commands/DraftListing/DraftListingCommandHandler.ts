import { IResult, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ListingDrafting } from '@Contexts/Listings/Domain/Listing/ListingDrafting';
import { IHosts } from '@Contexts/Listings/Domain/Listing/Ports/IHosts';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';

/** A signed-in host drafts a listing; its id is the operation's result. */
export class DraftListingCommandHandler extends CommandHandler<DraftListingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly hosts: IHosts,
  ) {
    super();
  }

  async execute({ payload }: DraftListingCommandEvent, context: ExecutionContext): Promise<IResult<{ id: string }>> {
    const host = requireSignedIn(context, 'Listings');
    if (host.isFailure()) return host;

    const listing = await new ListingDrafting(this.hosts).draft({ hostId: host.data, description: payload });
    if (listing.isFailure()) return listing;

    const saved = await this.listings.save(listing.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing.data, context);
    return Result.ok({ id: listing.data._id.value });
  }
}
