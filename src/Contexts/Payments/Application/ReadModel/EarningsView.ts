/**
 * What a host earned in one month, in cents: what was charged for its bookings, the provider's fees, what was refunded and what was paid
 * out. Each amount is a size, never negative; a kind that did not happen in the month is zero.
 */
export interface EarningsMonthView {
  /** The month, written YYYY-MM, by when the provider said each fact happened (UTC). */
  month: string;
  charged: number;
  fees: number;
  refunded: number;
  paidOut: number;
}
