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

/** A refund as the provider opened it: its word, which the domain validates and may refuse (ADR 34). */
export interface ProviderRefund {
  id: string;
  payment: string;
  amount: number;
  reference: string;
  status: string;
}

/** A payout as the provider made it: its word, which the domain validates and may refuse (ADR 37). */
export interface ProviderPayout {
  id: string;
  account: string;
  amount: number;
  reference: string;
  status: string;
}

/** A movement of money as the provider reports it on a day: money in positive, out negative, in cents (ADR 41). */
export interface ProviderTransaction {
  id: string;
  type: string;
  amount: number;
  reference: string;
  object: string;
  at: string;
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
  /**
   * Asks the provider to refund a payment of its own, for a reference (the booking's id), in cents (ADR 34). The same idempotency key
   * gives the same refund again; a refusal is a failed Result, and the refund is asked for again later.
   */
  createRefund(request: {
    payment: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderRefund>>;
  /**
   * Pays a host's enabled account an amount in cents, for a reference (the booking's id) (ADR 37). The same idempotency key gives the same
   * payout again, so a payout asked again after a crash is the one already made; a refusal is a failed Result, and the payout is asked
   * for again later.
   */
  createPayout(request: {
    account: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayout>>;
  /**
   * The provider's movements of money on a day, YYYY-MM-DD, of every type it reports (ADR 41). Read for a reconciliation, and never
   * stored: a refusal is a failed Result, and the reconciliation is asked for again.
   */
  transactionsOn(request: { day: string }): Promise<IResult<ProviderTransaction[]>>;
}
