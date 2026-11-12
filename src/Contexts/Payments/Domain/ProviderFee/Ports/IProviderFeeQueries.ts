/**
 * The provider's fees as Payments kept them for the transparency figures (feature 82, ADR 83): what the payments that succeeded from `from`
 * up to `to` (written as the moments are) cost in fees, in cents. Booking's and donations' payments alike.
 */
export interface IProviderFeeQueries {
  /** The fees in euros only (ADR 86). */
  totalBetween(from: string, to: string): Promise<number>;
  /** The fees in every other currency, one per currency with a fee, in the order of its code (ADR 86). */
  otherTotalsBetween(from: string, to: string): Promise<{ currency: string; amount: number }[]>;
}
