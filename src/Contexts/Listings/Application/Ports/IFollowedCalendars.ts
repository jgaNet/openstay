/**
 * Whether a listing follows outside calendars (another site's, a hotel's management system), asked of Booking through a port Listings owns
 * (the calendar-sync-health storm): such a listing is advised, never made, to take bookings on request. Booking keeps the calendars;
 * Listings keeps no copy.
 */
export interface IFollowedCalendars {
  /** Whether the listing's calendar follows at least one outside calendar. */
  followsOutsideCalendars(listingId: string): Promise<boolean>;
}
