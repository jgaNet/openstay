/** A booking as Trips asks for it (ADR 177): whose it is, its dates and status, and its listing's title. */
export interface TripBooking {
  bookingId: string;
  travellerId: string;
  listingId: string;
  listingTitle: string | null;
  checkIn: string;
  checkOut: string;
  status: string;
}

/**
 * The bookings a trip's stages hold, as Trips asks Booking (and Listings, for the title) for them. Trips owns the question; Booking's
 * and Listings' read models answer it.
 */
export interface ITripBookings {
  /** The booking, or null when there is none with that id. */
  findBooking(bookingId: string): Promise<TripBooking | null>;
  /** The bookings among the ids given, by id. */
  findBookings(bookingIds: string[]): Promise<Map<string, TripBooking>>;
}
