import { IResult } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

/** The calendars as aggregates: loaded and saved whole, one per listing. It answers no fact about the collection. */
export interface IListingCalendarRepository {
  /** The calendar of the listing, or null when no night of it has ever been blocked. */
  findByListing(listingId: string): Promise<ListingCalendar | null>;
  save(calendar: ListingCalendar): Promise<IResult<undefined>>;
}
