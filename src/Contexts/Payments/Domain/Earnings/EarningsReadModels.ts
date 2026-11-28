/**
 * What a host earned in one month, read from the ledger (ADR 50): the month as `YYYY-MM`, and four amounts in cents, each a magnitude:
 * what was charged for the host's bookings, the provider's fees, what was refunded (refunds and lost disputes), and what was paid out.
 * A kind with nothing in the month is 0.
 */
export interface MonthlyEarnings {
  month: string;
  /** The currency of the four amounts, ISO 4217 (ADR 88). */
  currency: string;
  charged: number;
  fees: number;
  refunded: number;
  paidOut: number;
}
