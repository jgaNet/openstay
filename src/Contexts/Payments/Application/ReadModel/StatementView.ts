/** The kinds of movement of money a statement lists: a payment, the provider's fee for it, a refund, a payout and a lost dispute. */
export type StatementLineType = 'charge' | 'fee' | 'refund' | 'payout' | 'dispute';

/** One movement of money, as the host reads it: when the provider said it happened, what kind, its booking, and its amount in cents (money in is positive). */
export interface StatementLineView {
  at: string;
  type: StatementLineType;
  bookingId: string;
  amount: number;
}

/** A host's statement over a range: the lines oldest first, and the balance at the end of the range (every line up to it). */
export interface StatementView {
  lines: StatementLineView[];
  balance: number;
}
