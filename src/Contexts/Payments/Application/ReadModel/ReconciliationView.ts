/** A pair the provider and OpenStay do not agree on: its type and reference, and the amount each side has (null where none). */
export interface ReconciliationMismatchView {
  type: string;
  reference: string;
  provider: number | null;
  openstay: number | null;
}

/** A day reconciled: how many pairs agree, and every pair that does not. */
export interface ReconciliationView {
  date: string;
  matched: number;
  mismatches: ReconciliationMismatchView[];
}
