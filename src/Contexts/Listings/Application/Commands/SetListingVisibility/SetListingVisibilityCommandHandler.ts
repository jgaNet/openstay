import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SearchVisibility } from '@Contexts/Listings/Domain/Listing/SearchVisibility';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetListingVisibilityCommandEvent } from './SetListingVisibilityCommandEvent';

/**
 * Sets whether a listing shows in the search, when the caller is its host or may change it for its organisation and it is not archived
 * (the unlisted-listing storm). Nothing to approve: it is undone the same way and touches neither prices nor bookings.
 */
export class SetListingVisibilityCommandHandler extends CommandHandler<SetListingVisibilityCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetListingVisibilityCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const visibility = SearchVisibility.create(payload.visibility);
    if (visibility.isFailure()) return visibility;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setVisibility(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      visibility.data,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
