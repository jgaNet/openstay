/**
 * Keeps the provider's fee of each payment that succeeded, at the moment OpenStay learned of it (feature 82, ADR 83). Written in the
 * transaction that makes the payment paid; the provider's fact is the key, so a repeated webhook counts once.
 */
export interface IProviderFeeLedger {
  record(fact: string, fee: number, at: string): Promise<void>;
}
