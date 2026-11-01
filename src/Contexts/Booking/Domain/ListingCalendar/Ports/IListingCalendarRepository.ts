import { IResult } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';

/** Loads and saves the calendars of listings. A listing has at most one calendar. */
export interface IListingCalendarRepository {
  /** The calendar of this listing, or undefined when no night of it was ever blocked. */
  findByListing(listingId: string): Promise<ListingCalendar | undefined>;
  /**
   * Stores the calendar at its version + 1. A stale version is a ConcurrencyConflict: a failed result, never thrown.
   */
  save(calendar: ListingCalendar): Promise<IResult<unknown>>;
}
