/**
 * The provider's fees as Payments kept them for the transparency figures (feature 82, ADR 83): what the payments that succeeded from `from`
 * up to `to` (written as the moments are) cost in fees, in cents. Booking's and donations' payments alike.
 */
export interface IProviderFeeQueries {
  totalBetween(from: string, to: string): Promise<number>;
}
