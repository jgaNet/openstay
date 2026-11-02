import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { NightRange } from '@Contexts/Listings/Domain/Listing/NightRange';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

import { ClearSeasonalPricesCommandEvent } from './ClearSeasonalPricesCommandEvent';

/** Clears a range of nights of the listing, when its host asks and it is not archived: those nights go back to its nightly price. */
export class ClearSeasonalPricesCommandHandler extends CommandHandler<ClearSeasonalPricesCommandEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly collaborators: ICollaborators,
  ) {
    super();
  }

  async execute({ payload }: ClearSeasonalPricesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Listings');
    if (by.isFailure()) return by;

    const range = NightRange.create({ from: payload.from, to: payload.to });
    if (range.isFailure()) return range;

    const listing = await this.listings.findById(payload.listingId);
    if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));

    const cleared = listing.clearSeasonalPrices(
      await callerOf(listing.organisationId, by.data, this.collaborators),
      range.data,
    );
    if (cleared.isFailure()) return cleared;

    const saved = await this.listings.save(listing);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(listing, context);
    return Result.ok();
  }
}
