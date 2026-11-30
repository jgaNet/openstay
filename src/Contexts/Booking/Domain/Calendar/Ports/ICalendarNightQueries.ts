import { ListingNightStates } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';

/**
 * What each night of some listings is at an instant, as their calendars say it: Booking's read of its calendars for another context that
 * asks through a port of its own (Hotels' UnitNights, ADR 109). A listing with no calendar has every night free.
 */
export interface ICalendarNightQueries {
  /** One answer per listing, in the order given; each night in the order of `nights` (YYYY-MM-DD). */
  nightStatesOf(listingIds: string[], nights: string[], at: Date): Promise<ListingNightStates[]>;
}
