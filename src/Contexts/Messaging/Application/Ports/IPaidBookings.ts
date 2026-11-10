/**
 * Whether a stay of a traveller at a listing has been paid, as Messaging asks Booking: contact details are held back in a conversation
 * until it has. Messaging owns the question; Booking's read model answers.
 */
export interface IPaidBookings {
  /** True once a booking of the traveller for the listing has a payment `paid` or `declared`, even if it is cancelled or refunded since. */
  hasPaid(travellerId: string, listingId: string): Promise<boolean>;
}
