/**
 * The money of one month a host's bookings moved, in cents, every amount positive: what was charged for the bookings, the provider's fees
 * on them, what was refunded, and what was paid out. A kind that did not happen in the month is 0 (feature 48).
 */
export interface MonthEarningsReadModel {
  /** The month, YYYY-MM, in UTC: the month the provider said each movement happened in. */
  month: string;
  charged: number;
  fees: number;
  refunded: number;
  paidOut: number;
}
