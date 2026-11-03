import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Pricing/Domain/ListingPrices/NightRange';
import { IListingPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPriceQueries';
import { NightlyPrice } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';
import { IListingHosts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

export type GetNightlyPricesQuery = { listingId: string; from: unknown; to: unknown };

/**
 * The price of each night of a range at a listing, in date order. Anyone who can see the listing reads them, its host and the
 * members of its organisation included (ADR 27); to anyone else the listing does not exist, and the answer is the same as for
 * an id that is not there.
 */
export class GetNightlyPricesQueryHandler extends QueryHandler<
  IListingPriceQueries,
  GetNightlyPricesQuery,
  IResult<NightlyPrice[]>
> {
  constructor(
    queries: IListingPriceQueries,
    private readonly listings: IListingHosts,
  ) {
    super(queries);
  }

  async execute(
    { listingId, from, to }: GetNightlyPricesQuery,
    context: ExecutionContext,
  ): Promise<IResult<NightlyPrice[]>> {
    const range = NightRange.create({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    const facts = await this.listings.findListing(listingId, context.auth.subjectId ?? null);
    if (!facts || !facts.visibleToCaller) return Result.fail(new NotFoundException('Pricing', 'Listing not found'));

    const prices = await this.queries.findNightlyPrices(
      listingId,
      range.data.value.from,
      range.data.value.to,
      facts.nightlyPrice,
    );
    return Result.ok(prices);
  }
}
