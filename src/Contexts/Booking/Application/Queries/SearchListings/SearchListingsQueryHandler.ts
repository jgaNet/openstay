import { IResult, Result } from '@Architecture/Domain';
import { QueryHandler } from '@Architecture/Application';

import { ICalendars } from '@Contexts/Booking/Domain/Search/Ports/ICalendars';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';
import { SearchCriteria, SearchRequest } from '@Contexts/Booking/Domain/Search/SearchCriteria';

/**
 * Anyone, signed in or not, searches. A search that makes no sense is refused by its criteria; the
 * listings come from Listings in the order the port states, and with a stay, those that do not take a
 * stay that long, or whose calendar cannot give every night, are left out. The handler never sorts.
 */
export class SearchListingsQueryHandler extends QueryHandler<IListingTerms, SearchRequest, IResult<ListingTerms[]>> {
  constructor(
    terms: IListingTerms,
    private readonly calendars: ICalendars,
  ) {
    super(terms);
  }

  async execute(request: SearchRequest): Promise<IResult<ListingTerms[]>> {
    const criteria = SearchCriteria.create(request);
    if (criteria.isFailure()) return criteria;
    const { city, guests, stay } = criteria.data;

    const found = await this.queries.publishedIn(city, guests);
    if (!stay) return Result.ok(found);
    const listings = found.filter(listing => stay.isWithin(listing));
    if (listings.length === 0) return Result.ok(listings);

    const free = new Set(
      await this.calendars.canGiveEvery(
        listings.map(({ id }) => id),
        stay.nights,
      ),
    );
    return Result.ok(listings.filter(({ id }) => free.has(id)));
  }
}
