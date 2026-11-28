import { StatementLineType } from '@Contexts/Payments/Domain/Statement/StatementReadModels';

/**
 * A movement of money the provider confirmed, as the ledger takes it down (ADR 39). `fact` names the provider's fact it is about
 * (`charge:{paymentId}`, `refund:{refundId}`...): the ledger holds one line per fact, so a fact the provider sends twice is one line.
 */
export interface StatementEntry {
  fact: string;
  hostId: string;
  at: string;
  type: StatementLineType;
  bookingId: string;
  /** The currency of the movement, ISO 4217: its payment's or its payout's, never mixed in one sum (ADR 88). */
  currency: string;
  /** The reference the provider knows the movement by, when it is not the booking's (a weekly payout's, ADR 49); else the booking's. */
  reference?: string;
  amount: number;
}

/** Writes the ledger's lines, in the transaction of the change that confirmed them (ADR 39, ADR 29). */
export interface IStatementLedger {
  record(entries: StatementEntry[]): Promise<void>;
}
