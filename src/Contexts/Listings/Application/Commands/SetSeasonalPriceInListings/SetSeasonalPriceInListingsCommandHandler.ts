import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { NoListingNamed } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { Season } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetSeasonalPriceInListingsCommandEvent } from './SetSeasonalPriceInListingsCommandEvent';

/**
 * Sets the same season on several listings of the caller, in one request. Every listing named is asked first: one that
 * does not exist, is not the caller's or is archived refuses the whole request, and nothing is saved. Otherwise every
 * listing is saved in the one transaction, each with its version check, so a concurrent change to one of them is
 * refused and the base handler re-reads and re-decides. A listing named twice takes the season once.
 */
export class SetSeasonalPriceInListingsCommandHandler extends CommandHandler<SetSeasonalPriceInListingsCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(
    { payload }: SetSeasonalPriceInListingsCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const season = Season.create({ from: payload.from, to: payload.to, nightlyPrice: payload.nightlyPrice });
    if (season.isFailure()) return season;

    const listingIds = [...new Set(payload.listingIds)];
    if (listingIds.length === 0) return Result.fail(new NoListingNamed());

    const changed: Listing[] = [];
    for (const listingId of listingIds) {
      const listing = await this.listings.findById(listingId);
      if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

      const set = listing.setSeasonalPrice(
        await callerOf(listing.organisationId, by.data, this.collaborators),
        season.data,
      );
      if (set.isFailure()) return set;
      changed.push(listing);
    }

    for (const listing of changed) {
      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
    }

    changed.forEach(listing => this.publishDomainEvents(listing, context));
    return Result.ok();
  }
}
