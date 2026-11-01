import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { NotAHost } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** A host drafts a place: a draft, seen by its host alone until it is published. Answers the new listing's id. */
export class DraftListingCommandHandler extends CommandHandler<DraftListingCommandEvent> {
  constructor(
    private listings: IListings,
    private hosts: IHosts,
  ) {
    super();
  }

  async execute({ payload }: DraftListingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const description = ListingDescription.create(payload);
    if (description.isFailure()) return description;

    const listing = Listing.create({ hostId: caller.data.value, description: description.data });
    if (listing.isFailure()) return listing;

    const saved = await this.listings.save(listing.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(listing.data, context);

    return Result.ok(listing.data._id.value);
  }
}
