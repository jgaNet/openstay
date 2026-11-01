import { ExecutionContext } from '@Architecture/Application';
import { CommandHandler } from '@Architecture/Application/CommandHandler';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { SetSeasonalPriceInListingsCommandEvent } from '@Contexts/Listings/Application/Commands/SetSeasonalPriceInListings/SetSeasonalPriceInListingsCommandEvent';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';
import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { NoListingNamed } from '@Contexts/Listings/Domain/Listing/ListingExceptions';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';

/**
 * A host prices the same nights in several of their listings, all or nothing (ADR 26): every listing is loaded, asked and
 * saved in the handler's transaction, so the first refusal rolls every save back. A listing its caller cannot see does not exist.
 */
export class SetSeasonalPriceInListingsCommandHandler extends CommandHandler<SetSeasonalPriceInListingsCommandEvent> {
  constructor(private listings: IListings) {
    super();
  }

  async execute(
    { payload }: SetSeasonalPriceInListingsCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Listings');
    if (caller.isFailure()) return caller;

    const ids = [...new Set(payload.listingIds)].sort();
    if (ids.length === 0) return Result.fail(new NoListingNamed());

    const span = NightSpan.create({ from: payload.from, to: payload.to });
    if (span.isFailure()) return span;

    const changed: Listing[] = [];
    for (const id of ids) {
      const listing = await this.listings.load(id);
      if (!listing || !isSeenBy(listing, caller.data.value)) {
        return Result.fail(new NotFoundException('Listings', 'Listing not found'));
      }
      const set = listing.setSeasonalPrice({
        actorId: caller.data.value,
        span: span.data,
        nightlyPrice: payload.nightlyPrice,
      });
      if (set.isFailure()) return set;
      changed.push(listing);
    }

    for (const listing of changed) {
      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(listing, context);
    }

    return Result.ok();
  }
}
