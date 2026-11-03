/** The kinds of movement of money a statement lists: a payment, the provider's fee for it, a refund, and a payout (feature 35). */
export type StatementLineType = 'charge' | 'fee' | 'refund' | 'payout' | 'dispute';

/**
 * One movement of money on a host's statement: when the provider said it happened, which booking it is for, and the amount in cents.
 * Money coming to the host is positive; a fee, a refund and a payout are negative.
 */
export interface StatementLineReadModel {
  at: string;
  type: StatementLineType;
  bookingId: string;
  amount: number;
}

/** A host's statement as the host's screen shows it: the lines of the range, oldest first, and the balance up to its end. */
export interface StatementReadModel {
  lines: StatementLineReadModel[];
  balance: number;
}
