import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { ICalendars } from '@Contexts/Booking/Application/Ports/ICalendars';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchFields, StaySearch } from '@Contexts/Booking/Domain/Search/StaySearch';
import { allowsCheckIn } from '@Contexts/Booking/Domain/Quote/BookingWindow';
import { checkInAllowed, checkOutAllowed } from '@Contexts/Booking/Domain/Quote/ArrivalDays';

/**
 * Published listings of a city, or inside an area, or both (ADR 18), that take the guests, pass the filters a search names
 * (the highest price, the amenities, pets: ADR 16) and, when dates are given, can give every night of the stay and take a stay of its length (its stay
 * limits). Anyone may search. The order is the port's (IListingTerms); this handler keeps it and never sorts.
 */
export class SearchListingsQueryHandler extends QueryHandler<IListingTerms, SearchFields, IResult<FoundListing[]>> {
  constructor(
    terms: IListingTerms,
    private calendars: ICalendars,
  ) {
    super(terms);
  }

  async execute(fields: SearchFields, _context: ExecutionContext): Promise<IResult<FoundListing[]>> {
    const search = StaySearch.create(fields);
    if (search.isFailure()) return Result.fail(search.error);

    const { city, area, guests, stay, maxPrice, amenities, pets } = search.data.details;
    const found = await this.queries.findPublished({ city, area, guests, maxPrice, amenities, pets });
    if (found.isFailure()) return Result.fail(found.error);
    const listings = found.data;
    if (!stay) return Result.ok(listings);

    const at = new Date().toISOString();
    const kept: FoundListing[] = [];
    for (const listing of listings) {
      if (stay.nights < listing.minNights || stay.nights > listing.maxNights) continue;
      // A stay the listing's window refuses is not found at all: the same rule the quote applies (ADR 21).
      if (!allowsCheckIn(listing.bookingWindow, stay.checkIn, at)) continue;
      // The days of the week the listing takes for a stay's start and end are the same rule the quote applies (ADR 22).
      if (!checkInAllowed(listing.arrivalDays, stay.checkIn) || !checkOutAllowed(listing.arrivalDays, stay.checkOut))
        continue;
      if (await this.calendars.canGiveNights(listing.id, stay.checkIn, stay.checkOut, at)) kept.push(listing);
    }
    return Result.ok(kept);
  }
}
