import { IResult } from '@Architecture/Domain';

/** An account as the provider opened it: its word, which the domain validates and may refuse. */
export interface ProviderAccount {
  id: string;
  status: string;
  onboardingUrl: string;
}

/**
 * The payment provider, as Payments needs it: the only one who knows what happened to money. A call that fails, or a
 * provider that is not configured, is a failed Result, never a throw.
 */
export interface IPaymentProvider {
  /** Opens an account for a reference. The same idempotency key gives the same account again. */
  openAccount(request: { reference: string; idempotencyKey: string }): Promise<IResult<ProviderAccount>>;
}
