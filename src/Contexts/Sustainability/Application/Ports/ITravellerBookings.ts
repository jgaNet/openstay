/**
 * Whether a booking is the account's own, as Booking states it (request 80): a donation may be given beside one of the donor's bookings
 * and no other. Sustainability owns the question; the adapter answers it from Booking's read model.
 */
export interface ITravellerBookings {
  isTravellersBooking(bookingId: string, accountId: string): Promise<boolean>;
}
