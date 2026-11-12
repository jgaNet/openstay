/**
 * A month's transparency figures, as anyone reads them (feature 82): money in cents and counts, and nothing private, so no booking, host,
 * traveller or donor. `costPerBooking` is `null` in a month with no booking.
 */
export interface TransparencyFigures {
  month: string;
  bookings: number;
  providerFees: number;
  donations: number;
  runningCosts: number;
  costPerBooking: number | null;
}
