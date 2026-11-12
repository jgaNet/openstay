/**
 * How many bookings were confirmed in a window, as Booking states it (feature 82): a booking made confirmed, or a request its host accepted,
 * counted once. Sustainability owns the question; the adapter answers it from Booking's read model.
 */
export interface IMonthlyBookings {
  confirmedBetween(from: string, to: string): Promise<number>;
}
