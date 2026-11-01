import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { Search } from '@Contexts/Booking/Domain/Search/Search';
import { staysOnArrivalDays } from '@Contexts/Booking/Domain/Quote/ArrivalDays';
import { stayWithinWindow } from '@Contexts/Booking/Domain/Quote/BookingWindow';
import { nightOf } from '@Contexts/Booking/Domain/Night';

/** What a traveller gave: the raw values of the search, validated by Search. */
export type SearchListingsQuery = {
  city?: unknown;
  south?: unknown;
  west?: unknown;
  north?: unknown;
  east?: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  guests?: unknown;
  maxPrice?: unknown;
  amenities?: unknown;
  pets?: unknown;
};

/**
 * The published listings of a place (a city, an area of the map, or both) that take the guests, pass the filters, take a stay of this many nights, and can
 * give every night of the stay, in the order the port states. A search that makes no sense is a refusal. It keeps the
 * port's order: it never sorts.
 */
export class SearchListingsQueryHandler extends QueryHandler<
  IListingTerms,
  SearchListingsQuery,
  IResult<ListingTerms[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendars,
  ) {
    super(listings);
  }

  async execute(query: SearchListingsQuery, _: ExecutionContext): Promise<IResult<ListingTerms[]>> {
    const search = Search.create(query);
    if (search.isFailure()) return Result.fail(search.error);

    const { city, area, guests, stay, filters } = search.data.value;
    const listings = await this.queries.findPublished({ city, area }, guests, filters);
    if (!stay) return Result.ok(listings);

    const free: ListingTerms[] = [];
    for (const listing of listings) {
      if (stay.nights < listing.minNights || stay.nights > listing.maxNights) continue;
      if (stayWithinWindow(listing.bookingWindow, nightOf(stay.checkIn)).isFailure()) continue;
      if (staysOnArrivalDays(listing.arrivalDays, nightOf(stay.checkIn), nightOf(stay.checkOut)).isFailure()) continue;
      if (await this.calendars.canGiveEveryNight(listing.id, stay)) free.push(listing);
    }
    return Result.ok(free);
  }
}
