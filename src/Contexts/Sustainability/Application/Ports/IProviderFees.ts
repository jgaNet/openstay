/**
 * What the provider's fees were in a window, for the payments that succeeded (feature 82): booking payments and donations alike, in cents.
 * Payments owns them; the adapter answers from Payments' read model.
 */
export interface IProviderFees {
  /** The fees in euros (ADR 86). */
  feesBetween(from: string, to: string): Promise<number>;
  /** The fees in other currencies, one per currency with a fee, in alphabetical order of its code (ADR 86). */
  otherFeesBetween(from: string, to: string): Promise<{ currency: string; amount: number }[]>;
}
