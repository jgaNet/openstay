import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { permissionOver } from '@Contexts/Listings/Application/Permissions/permissionOver';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IOwnNightPrices } from '@Contexts/Listings/Application/Ports/IOwnNightPrices';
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
 * The price of each night of a range, in date order: the price its host gave it alone in Pricing (feature 45), else its season's,
 * else the listing's nightly price. Anyone who can see the
 * listing reads it: a published one for all, any other for its host and for a member of its organisation, and not found for the rest.
 */
export class GetNightlyPricesQueryHandler extends QueryHandler<
  IListingQueries,
  NightlyPricesQuery,
  IResult<NightPrice[]>
> {
  constructor(
    queries: IListingQueries,
    private collaborators: ICollaborators,
    private ownNightPrices: IOwnNightPrices,
  ) {
    super(queries);
  }

  async execute(
    { listingId, from, to }: NightlyPricesQuery,
    context: ExecutionContext,
  ): Promise<IResult<NightPrice[]>> {
    const listing = await this.queries.findById(listingId);
    const permission = listing ? await permissionOver(listing, context.auth.subjectId, this.collaborators) : null;
    if (!listing || !isSeenBy(listing, context.auth.subjectId, permission !== null)) {
      return Result.fail(new NotFoundException('Listings', 'Listing not found'));
    }

    const span = NightSpan.create({ from, to });
    if (span.isFailure()) return span;

    const seasons = SeasonalPrices.create(await this.queries.findSeasons(listingId));
    if (seasons.isFailure()) return seasons;
    const nights = span.data.nights();
    const own = new Map(
      (await this.ownNightPrices.of(listingId, nights)).map(night => [night.date, night.nightlyPrice]),
    );
    return Result.ok(
      seasons.data
        .pricesOf(nights, listing.nightlyPrice)
        .map(night => ({ date: night.date, nightlyPrice: own.get(night.date) ?? night.nightlyPrice })),
    );
  }
}
