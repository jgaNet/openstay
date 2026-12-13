/**
 * A movement of money a host's statement lists (ADR 39): a charge is what a payment brought in, a fee what the provider kept of it, a refund
 * and a payout what moved money out again, and a dispute the provider said was lost what the bank took back (ADR 43). Money coming to the host is positive, money leaving it negative.
 */
export type StatementLineType = 'charge' | 'fee' | 'refund' | 'payout' | 'dispute';

/** One line of a host's statement: when the provider said it happened (`at`, an ISO instant), what it was, of which booking, in cents. */
export interface StatementLine {
  at: string;
  type: StatementLineType;
  bookingId: string;
  amount: number;
}

/**
 * A host's statement over a range, in one currency: the lines in it, the oldest first, and the balance up to the end of the range, what
 * Port Ouvert holds for the host in that currency (ADR 39, ADR 88).
 */
export interface Statement {
  /** The currency every amount is in, ISO 4217; `EUR` when none was asked. */
  currency: string;
  lines: StatementLine[];
  balance: number;
}
