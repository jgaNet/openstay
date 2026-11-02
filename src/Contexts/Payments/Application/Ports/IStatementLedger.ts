import type { StatementLineType } from '@Contexts/Payments/Application/ReadModel/StatementView';

/**
 * One line of a host's statement, written from one fact the provider confirmed. Its `id` names that fact (`charge:<payment>`,
 * `fee:<payment>`, `refund:<refund>`, `payout:<payout>`), so a fact is one line and no other.
 */
export interface StatementLine {
  id: string;
  hostId: string;
  bookingId: string;
  type: StatementLineType;
  /** In cents: money to the host is positive, money from it negative. */
  amount: number;
  /** When the provider said the fact happened, as an ISO time. */
  at: string;
}

/** What Payments writes to a host's statement. Written by the reactions to the facts, in their own transaction (docs/adr/0037). */
export interface IStatementLedger {
  record(line: StatementLine): Promise<void>;
}
