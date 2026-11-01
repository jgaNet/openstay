import { QueryHandler } from '@Architecture/Application';
import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IListingCalendarQueries } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { noticeOf, withinBookingWindow } from '@Contexts/Booking/Domain/BookingWindow';
import { checkInAllowed, checkOutAllowed } from '@Contexts/Booking/Domain/ArrivalDays';
import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { StaySearch, StaySearchFields } from '@Contexts/Booking/Domain/Search/StaySearch';
import { SearchFilters, SearchFiltersFields } from '@Contexts/Booking/Domain/Search/SearchFilters';

/** A search as a traveller asks it: the stay and the guests, and the filters that narrow what is found. */
export type SearchListingsFields = StaySearchFields & SearchFiltersFields;

/**
 * Anyone searches, signed in or not. The search is refused when it makes no sense (no city, a stay with one
 * date, a stay of no night, fewer than one guest); otherwise it answers the published listings of the city
 * that take the guests, in the order the port states, and never sorts them itself.
 *
 * The filters (a highest price, amenities, pets) are asked of the port, which leaves out the listings that do not pass
 * them, and a filter that makes no sense is refused like any other part of the search.
 *
 * With a stay, a listing is found only when the stay's length is within the listing's stay limits, the stay starts within
 * the listing's booking window (docs/adr/0018-the-booking-window.md) and none of its nights is blocked by the host
 * (docs/adr/0004-the-calendar-and-the-stay-limits.md). Without a stay there are no nights to check, so the limits, the
 * window and the calendar do not apply. `at` is the moment the search is made: the window is counted from its day.
 */
export class SearchListingsQueryHandler extends QueryHandler<
  IListingTerms,
  SearchListingsFields,
  IResult<FoundListing[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly calendars: IListingCalendarQueries,
  ) {
    super(listings);
  }

  async execute(
    fields: SearchListingsFields,
    _context: ExecutionContext,
    at: Date = new Date(),
  ): Promise<IResult<FoundListing[]>> {
    const search = StaySearch.from(fields);
    if (search.isFailure()) return Result.fail(search.error);
    const filters = SearchFilters.from(fields);
    if (filters.isFailure()) return Result.fail(filters.error);

    let found = await this.queries.publishedIn(search.data.city, search.data.guests, {
      ...filters.data.fields,
      area: search.data.area,
    });
    const stay = search.data.stay;
    if (stay) {
      const today = at.toISOString().slice(0, 10);
      const notice = noticeOf(stay.checkIn, today);
      const fits = found.filter(
        listing =>
          stay.nights >= listing.minNights &&
          stay.nights <= listing.maxNights &&
          withinBookingWindow(listing.bookingWindow, notice) &&
          checkInAllowed(listing.arrivalDays, stay.checkIn) &&
          checkOutAllowed(listing.arrivalDays, stay.checkOut),
      );
      const blocked = new Set(
        await this.calendars.listingsWithBlockedNights(
          fits.map(listing => listing.id),
          stay.checkIn,
          stay.checkOut,
        ),
      );
      found = fits.filter(listing => !blocked.has(listing.id));
    }

    return Result.ok(
      found.map(listing => ({
        id: listing.id,
        hostId: listing.hostId,
        title: listing.title,
        city: listing.city,
        capacity: listing.capacity,
        nightlyPrice: listing.nightlyPrice,
        cleaningFee: listing.cleaningFee,
        cancellationPolicy: listing.cancellationPolicy,
        status: listing.status,
      })),
    );
  }
}
