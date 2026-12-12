/**
 * Whether a listing follows outside calendars, from the store: Booking's read of its calendars for another context that asks through a
 * port of its own (Listings' FollowedCalendars, the calendar-sync-health storm). A listing with no calendar follows none.
 */
export interface IOutsideCalendarQueries {
  followsOutsideCalendars(listingId: string): Promise<boolean>;
}
