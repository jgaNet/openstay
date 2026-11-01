import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingQueries } from '@Contexts/Listings/Application/Ports/IListingQueries';
import { isSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { NightSpan } from '@Contexts/Listings/Domain/Listing/NightSpan';
import { NightPrice, SeasonalPrices } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';

export interface NightlyPricesQuery {
  listingId: string;
  from: string;
  to: string;
}

/**
 * The price of each night of a range, in date order: its season's, or the listing's nightly price. Anyone who can see the
 * listing reads it: a published one for all, any other for its host, and not found for the rest.
 */
export class GetNightlyPricesQueryHandler extends QueryHandler<
  IListingQueries,
  NightlyPricesQuery,
  IResult<NightPrice[]>
> {
  async execute(
    { listingId, from, to }: NightlyPricesQuery,
    context: ExecutionContext,
  ): Promise<IResult<NightPrice[]>> {
    const listing = await this.queries.findById(listingId);
    if (!listing || !isSeenBy(listing, context.auth.subjectId)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const span = NightSpan.create({ from, to });
    if (span.isFailure()) return span;

    const seasons = SeasonalPrices.create(await this.queries.findSeasons(listingId));
    if (seasons.isFailure()) return seasons;
    return Result.ok(seasons.data.pricesOf(span.data.nights(), listing.nightlyPrice));
  }
}
