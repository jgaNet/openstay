import type { Movement } from '@Contexts/Payments/Domain/Reconciliation/Reconciliation';

/**
 * What Payments reads of its own ledger for a reconciliation, answered from committed lines only: every host's movements of money
 * on a day, summed by type and by reference (the booking). Read models only.
 */
export interface IReconciliationQueries {
  /** The movements the ledger recorded on `day` (YYYY-MM-DD, UTC), by type and booking. */
  movementsOn(day: string): Promise<Movement[]>;
}
