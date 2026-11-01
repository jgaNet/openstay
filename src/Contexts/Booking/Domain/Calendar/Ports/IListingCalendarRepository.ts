import { IResult } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

export interface IListingCalendarRepository {
  /** The listing's calendar, or null before its host first touched it. */
  findByListing(listingId: string): Promise<ListingCalendar | null>;
  /** Refuses, with a ConcurrencyConflictException, a calendar no longer at the version it was read at. */
  save(calendar: ListingCalendar): Promise<IResult<void>>;
}
