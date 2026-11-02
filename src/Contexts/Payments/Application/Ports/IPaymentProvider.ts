import { IResult } from '@Architecture/Domain';

/** The account as the provider answers it, as it is: the aggregate checks it, and nothing here decides a rule. */
export interface ProviderAccount {
  id: string;
  status: string;
  onboardingUrl: string;
}

/** The payment as the provider answers it, as it is: the payment aggregate checks it, and nothing here decides a rule. */
export interface ProviderPayment {
  id: string;
  amount: number;
  reference: string;
  status: string;
  payUrl: string;
}

/**
 * The payment provider, the only one who knows what happened to money (ADR 29). Its answers are plain values; a refusal, a
 * silence or an answer that cannot be read is a failed Result.
 */
export interface IPaymentProvider {
  /**
   * Opens an account for `reference`. The same `idempotencyKey` sent again gives the first account again, never a second one.
   */
  openAccount(request: { reference: string; idempotencyKey: string }): Promise<IResult<ProviderAccount>>;

  /**
   * Asks for a payment of `amount` (cents) under `reference`, which is the booking's id. The same `idempotencyKey` sent again gives
   * the first payment again, never a second one (ADR 32).
   */
  createPayment(request: {
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayment>>;
}
