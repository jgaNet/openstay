import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Season } from '@Contexts/Listings/Domain/Listing/Season';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { loadListingOf } from '@Contexts/Listings/Application/Commands/loadListingOf';
import { SetSeasonalPriceCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPrice/SetSeasonalPriceCommandEvent';

/**
 * The host of a listing sets a nightly price for a range of nights: the season is checked, then the listing is saved
 * with it. A later season replaces an earlier one on the nights they share.
 */
export class SetSeasonalPriceCommandHandler extends CommandHandler<SetSeasonalPriceCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute(event: SetSeasonalPriceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const loaded = await loadListingOf(this.listings, this.collaborators, event.payload.id, caller.data.value);
    if (loaded.isFailure()) return loaded;

    const season = Season.from({
      from: event.payload.from,
      to: event.payload.to,
      nightlyPrice: event.payload.nightlyPrice,
    });
    if (season.isFailure()) return season;

    const listing = loaded.data;
    const changed = listing.setSeasonalPrice(season.data);
    if (changed.isFailure()) return changed;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
