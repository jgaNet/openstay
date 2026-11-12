/**
 * What the provider's fees were in a window, for the payments that succeeded (feature 82): booking payments and donations alike, in cents.
 * Payments owns them; the adapter answers from Payments' read model.
 */
export interface IProviderFees {
  feesBetween(from: string, to: string): Promise<number>;
}
