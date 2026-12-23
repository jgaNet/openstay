/** One booking of a traveller, as the passport needs it: its listing, its host, its status and when the stay ends. */
export interface TravellerStay {
  bookingId: string;
  listingId: string;
  hostId: string;
  status: 'requested' | 'confirmed' | 'declined' | 'expired' | 'cancelled' | 'lapsed' | 'withdrawn';
  checkIn: string;
  checkOut: string;
}

/**
 * The bookings of a traveller, every status, a fact of Booking asked by Accounts through a port it owns (ADR 145) and answered by an
 * adapter over Booking's read model. The passport reads from them who may see it (a host with a request or a booking of the
 * traveller) and its stamps (the stays completed).
 */
export interface ITravellerStays {
  staysOf(travellerId: string): Promise<TravellerStay[]>;
}
