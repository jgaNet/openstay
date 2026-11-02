import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Season } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { SetSeasonalPriceCommandEvent } from './SetSeasonalPriceCommandEvent';

/** Sets a season on the listing, when its host asks and it is not archived: the nights it names take its price. */
export class SetSeasonalPriceCommandHandler extends CommandHandler<SetSeasonalPriceCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: SetSeasonalPriceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const season = Season.create({ from: payload.from, to: payload.to, nightlyPrice: payload.nightlyPrice });
    if (season.isFailure()) return season;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const set = listing.setSeasonalPrice(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      season.data,
    );
    if (set.isFailure()) return set;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
