import { ProviderKind } from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsReadModels';

/**
 * One payment through the provider that succeeded, as the ledger keeps it: what the provider took (`took`), the fee it gave (`fee`), the
 * kind of payment (a booking's bears its fee on its host, a donation's on Port Ouvert) and the moment Port Ouvert learned of it. `fact` is the
 * provider's fact, so a repeated webhook counts once.
 */
export type ProviderSuccess = {
  fact: string;
  kind: ProviderKind;
  took: number;
  fee: number;
  /** The currency of `took` and `fee`: the payment's, ISO 4217; the euro when not given (ADR 86). */
  currency?: string;
  /** The card fee line of the booking, in cents, when the traveller bears the fee (feature 90); 0 or absent otherwise. */
  cardFee?: number;
  at: string;
};

/**
 * Keeps every payment through the provider that succeeded, at the moment Port Ouvert learned of it (features 82 and 83, ADR 83 and ADR 84).
 * Written in the transaction that makes the payment paid, whatever its fee: a zero fee is still a payment that counts.
 */
export interface IProviderFeeLedger {
  record(success: ProviderSuccess): Promise<void>;
}
