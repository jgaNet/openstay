import { IResult } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

/**
 * The calendars as the write side needs them: whole aggregates, loaded at the version they were stored at. A calendar
 * saved over a newer version is refused with a ConcurrencyConflict, and the handler re-reads (ADR 8).
 */
export interface IListingCalendars {
  /** The calendar of the listing, or null when no night of it was ever blocked or freed. */
  load(listingId: string): Promise<ListingCalendar | null>;
  save(calendar: ListingCalendar): Promise<IResult<unknown>>;
}
