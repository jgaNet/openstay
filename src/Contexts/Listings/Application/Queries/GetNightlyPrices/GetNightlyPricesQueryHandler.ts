import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { NightlyPrice } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { NightRange } from '@Contexts/Listings/Domain/Listing/NightRange';
import { canBeSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

export type GetNightlyPricesQuery = { listingId: string; from: unknown; to: unknown };

/**
 * The price of each night of a range at a listing, in date order. Anyone who can see the listing reads them; to anyone
 * else the listing does not exist, and the answer is the same as for an id that is not there.
 */
export class GetNightlyPricesQueryHandler extends QueryHandler<
  IListingQueries,
  GetNightlyPricesQuery,
  IResult<NightlyPrice[]>
> {
  async execute(
    { listingId, from, to }: GetNightlyPricesQuery,
    context: ExecutionContext,
  ): Promise<IResult<NightlyPrice[]>> {
    const range = NightRange.create({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    const listing = await this.queries.findView(listingId);
    if (!listing || !canBeSeenBy(listing, context.auth.subjectId)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const prices = await this.queries.findNightlyPrices(listingId, range.data.value.from, range.data.value.to);
    if (!prices) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    return Result.ok(prices);
  }
}
