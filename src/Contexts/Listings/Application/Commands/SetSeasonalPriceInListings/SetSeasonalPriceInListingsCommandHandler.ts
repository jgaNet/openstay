import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { NoListingNamed } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { Season } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

import { SetSeasonalPriceInListingsCommandEvent } from './SetSeasonalPriceInListingsCommandEvent';

/**
 * Sets the same season on several listings of the caller's own, as their host, in one request. A manager of the
 * organisation a listing is in does not set it through this command: it sets it on each listing through the listing's own
 * route. Every listing named is asked first: one that does not exist, that the caller does not host or that is archived
 * refuses the whole request, and nothing is saved. Otherwise every listing is saved in the one transaction, each with its
 * version check, so a concurrent change to one of them is refused and the base handler re-reads and re-decides. A listing
 * named twice takes the season once.
 */
export class SetSeasonalPriceInListingsCommandHandler extends CommandHandler<SetSeasonalPriceInListingsCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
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

      // The host alone: a manager of the listing's organisation is not the host, and the listing refuses it as such.
      const set = listing.setSeasonalPrice({ id: by.data, managesOrganisation: false }, season.data);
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
