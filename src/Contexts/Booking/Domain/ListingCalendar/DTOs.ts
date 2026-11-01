/**
 * A night taken by a booking: its night as YYYY-MM-DD, the booking that took it, and, for a night held by a request, the
 * moment the hold ends (ISO 8601). A confirmed booking's night has no end. A night a traveller's hold holds names that
 * traveller in `holderId`.
 */
export interface TakenNight {
  night: string;
  bookingId: string;
  heldUntil?: string;
  holderId?: string;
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
