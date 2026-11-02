import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Season } from '@Contexts/Listings/Domain/Listing/Season';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { NoListingNamed } from '@Contexts/Listings/Domain/Listing/SeasonalPriceExceptions';
import { loadHostedListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';

/**
 * The host sets one nightly price for a range of nights in several of their listings, all or nothing. The season is
 * checked once; each listing must be hosted by the caller, a manager of its organisation is refused since the listing's
 * own route serves them, and is given the season as SetSeasonalPrice gives it. Every listing is saved in the command's
 * one transaction, each with its version check. A repeated listing is changed once.
 */
export class SetSeasonalPriceInListingsCommandHandler extends CommandHandler<SetSeasonalPriceInListingsCommandEvent> {
  constructor(private readonly listings: IListingRepository) {
    super();
  }

  async execute(event: SetSeasonalPriceInListingsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const { listingIds, from, to, nightlyPrice } = event.payload;
    if (listingIds.length === 0) return Result.fail(new NoListingNamed());

    const season = Season.from({ from, to, nightlyPrice });
    if (season.isFailure()) return season;

    const changed: Listing[] = [];
    for (const id of new Set(listingIds)) {
      const loaded = await loadHostedListingOf(this.listings, id, caller.data.value);
      if (loaded.isFailure()) return loaded;

      const set = loaded.data.setSeasonalPrice(season.data);
      if (set.isFailure()) return set;
      changed.push(loaded.data);
    }

    for (const listing of changed) {
      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
    }

    for (const listing of changed) this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
