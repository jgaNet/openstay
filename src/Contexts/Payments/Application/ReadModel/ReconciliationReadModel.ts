/**
 * One movement the two sides disagree on, as an administrator is shown it: its type and reference, and each side's amount in cents, or
 * null on the side that holds none (ADR 41).
 */
export interface ReconciliationMismatchReadModel {
  type: string;
  reference: string;
  provider: number | null;
  openstay: number | null;
}

/** A day's reconciliation: how many pairs agree, and every mismatch (ADR 41). */
export interface ReconciliationReadModel {
  date: string;
  matched: number;
  mismatches: ReconciliationMismatchReadModel[];
}
