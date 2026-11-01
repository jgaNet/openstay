/** A night taken by a booking: its night as YYYY-MM-DD, and the booking that took it. */
export interface TakenNight {
  night: string;
  bookingId: string;
}

/**
 * What a listing's calendar is when it is stored: the nights its host blocked, the nights bookings took, as
 * YYYY-MM-DD, and the version it was read at.
 */
export interface CalendarSnapshot {
  id: string;
  listingId: string;
  blockedNights: string[];
  takenNights: TakenNight[];
  version: number;
}
