import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';

/**
 * Port Ouvert's own record of the money the provider confirmed, over a range of instants, summed per type and booking: the ledger, as a
 * read model. Never an aggregate (ADR 41).
 */
export interface ILedgerMovements {
  findMovements(range: StatementRange): Promise<Movement[]>;
}
