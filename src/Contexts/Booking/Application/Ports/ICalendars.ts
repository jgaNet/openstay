/**
 * The nights a listing can give, as Booking's calendars keep them: a night is given unless the host blocked it or a
 * request or a booking holds it (ADR 5). A search keeps the listings that can give every night of the stay asked for.
 */
export interface ICalendars {
  /**
   * Whether the listing can give every night from the check-in up to the night before the check-out, at `at`: a night a
   * request holds is not given until the request's time is up (ADR 8).
   */
  canGiveNights(listingId: string, checkIn: string, checkOut: string, at: string): Promise<boolean>;
}
