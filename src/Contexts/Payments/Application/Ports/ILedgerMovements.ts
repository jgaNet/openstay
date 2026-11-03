import { StatementLineType } from '@Contexts/Payments/Application/ReadModel/StatementReadModel';

/** One movement of money the ledger holds, as a reconciliation compares it: its type, the booking it is for, and its amount in cents. */
export interface LedgerMovement {
  type: StatementLineType;
  reference: string;
  amount: number;
}

/**
 * The ledger's movements of one day, of every host, for an administrator's reconciliation (ADR 41). Read from Payments' own ledger; a
 * host's statement never sees another host's lines, and this read is only for administrators.
 */
export interface ILedgerMovements {
  /** The movements whose day (UTC) is `day`, YYYY-MM-DD, in the order they were kept. */
  movementsOn(day: string): Promise<LedgerMovement[]>;
}
