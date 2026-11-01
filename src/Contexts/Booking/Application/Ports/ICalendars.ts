/**
 * The nights a listing can give, as Booking's calendars keep them: a night is given unless the host blocked it or a
 * request or a booking holds it. A search keeps the listings that can give every night of the stay asked for (ADR 4).
 */
export interface ICalendars {
  /** Whether the listing can give every night from the check-in up to the night before the check-out. */
  canGiveNights(listingId: string, checkIn: string, checkOut: string): Promise<boolean>;
}
