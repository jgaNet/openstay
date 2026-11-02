import { IResult } from '@Architecture/Domain';

/** An account as the provider opened it: its word, which the domain validates and may refuse. */
export interface ProviderAccount {
  id: string;
  status: string;
  onboardingUrl: string;
}

/** A payment as the provider opened it: its word, which the domain validates and may refuse. */
export interface ProviderPayment {
  id: string;
  amount: number;
  reference: string;
  status: string;
  payUrl: string;
}

/**
 * The payment provider, as Payments needs it: the only one who knows what happened to money. A call that fails, or a
 * provider that is not configured, is a failed Result, never a throw.
 */
export interface IPaymentProvider {
  /** Opens an account for a reference. The same idempotency key gives the same account again. */
  openAccount(request: { reference: string; idempotencyKey: string }): Promise<IResult<ProviderAccount>>;
  /** Opens a payment of an amount in cents, for a reference (the booking's id). The same idempotency key gives the same payment again (ADR 32). */
  createPayment(request: {
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayment>>;
}
