import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { IListingRatings, ListingRatingView } from '@Contexts/Booking/Application/Ports/IListingRatings';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { SearchFilters } from '@Contexts/Booking/Domain/Search/Search';

/** No filter: the index is every listing the search shows, whatever a traveller would filter on. */
const EVERY_LISTING: SearchFilters = {
  currency: null,
  maxPrice: null,
  amenities: [],
  settings: [],
  pets: false,
  free: false,
  venues: false,
  eventType: null,
  instant: false,
  cancellation: null,
  verified: false,
  minRating: null,
  deals: false,
  writtenIn: null,
};

/** The query takes nothing: the index is the same for everyone. */
export type GetListingIndexQuery = Record<string, never>;

/** A listing the search shows, as the index answers it: enough to name its page and its city's; the page reads the rest. */
export interface ListingIndexEntry {
  id: string;
  title: string;
  city: string;
  country: string;
  rating: ListingRatingView | null;
}

/**
 * Every listing the search shows, wherever it is (the indexable-pages storm, ADR 136): published, listed by its host, not a unit of
 * a room type (the port's own exclusions), not of a suspended host and not an example (the search's), so that a page exists for
 * exactly what a traveller could find and book. In the port's order. Anyone reads it: the job that writes the site's pages does.
 */
export class GetListingIndexQueryHandler extends QueryHandler<
  IListingTerms,
  GetListingIndexQuery,
  IResult<ListingIndexEntry[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly ratings: IListingRatings,
    private readonly suspended: ISuspendedHosts,
    private readonly demoHosts: IDemoHosts,
    private readonly clock: Clock,
    private readonly testers: ITesters,
  ) {
    super(listings);
  }

  async execute(_: GetListingIndexQuery, __: ExecutionContext): Promise<IResult<ListingIndexEntry[]>> {
    const found = await this.queries.findPublished({ city: null, area: null }, 1, EVERY_LISTING);
    const hosts = found.map(listing => listing.hostId);
    const suspended = await this.suspended.suspendedAmong(hosts);
    const demo = await this.demoHosts.demoAmong(hosts);
    // A test host's listings are nobody's to index (ADR 212): the index is public.
    const tested = await this.testers.testersAmong(hosts);
    const shown = found.filter(
      listing => !suspended.has(listing.hostId) && !demo.has(listing.hostId) && !tested.has(listing.hostId),
    );
    const ratings = await this.ratings.findRatings(
      shown.map(listing => listing.id),
      dayOf(this.clock()),
    );
    return Result.ok(
      shown.map(listing => ({
        id: listing.id,
        title: listing.title,
        city: listing.city,
        country: listing.country,
        rating: ratings.get(listing.id) ?? null,
      })),
    );
  }
}
