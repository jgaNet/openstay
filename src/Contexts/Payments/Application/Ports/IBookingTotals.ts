/**
 * The total a booking owes now, in cents, as Booking states it (ADR 156): Payments owns the question, Booking's read model answers it.
 * Null when Booking states no such booking. Asked when a payment is asked of the provider, in the same transaction, so that a move
 * Booking committed and Payments has not heard yet is never paid at the old total.
 */
export interface IBookingTotals {
  totalOf(bookingId: string): Promise<number | null>;
}
