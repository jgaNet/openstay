/**
 * What the transparency figures read of Sustainability's own tables (feature 82): the running costs entered for a month, and the donations
 * paid in a window, before the provider's fee. Both are cents; neither is an aggregate.
 */
export interface ITransparencyQueries {
  /** The running costs entered for the month (YYYY-MM), in cents; 0 when none was entered. */
  runningCostsOf(month: string): Promise<number>;
  /** The donations paid from `from` up to `to` (written as paid times are), in cents, before the provider's fee. */
  donationsPaidBetween(from: string, to: string): Promise<number>;
}
