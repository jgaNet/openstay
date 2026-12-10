import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { FreeHosting } from '@Contexts/Listings/Domain/Listing/FreeHosting';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetFreeHostingCommandEvent } from './SetFreeHostingCommandEvent';

/**
 * Makes a listing hosted for free, or let for a price again, when the caller is its host and it is not archived (the
 * free-hosting storm). A free listing is on request; a paid one needs its nightly price.
 */
export class SetFreeHostingCommandHandler extends CommandHandler<SetFreeHostingCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetFreeHostingCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    let freeHosting: FreeHosting | null = null;
    if (payload.free) {
      const created = FreeHosting.create(payload.maxNights, payload.cardRequired === true);
      if (created.isFailure()) return created;
      freeHosting = created.data;
    }

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setFreeHosting(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      freeHosting,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
