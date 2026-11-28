/**
 * The bookings a traveller has, as Messaging asks Booking for them: a conversation may be about one of them, and a traveller who
 * has one of a listing may write to its host whatever the listing's state. Messaging owns the question; Booking's read model answers.
 */
export interface ITravellerBookings {
  /** The ids of the traveller's bookings of the listing, whatever their status. */
  findBookingIds(travellerId: string, listingId: string): Promise<string[]>;
}
