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
  /** The currency of the amount, ISO 4217, as the provider answers it (ADR 86). */
  currency: string;
  reference: string;
  status: string;
  payUrl: string;
}

/** The refund as the provider answers it, as it is: the payment aggregate checks it, and nothing here decides a rule (ADR 34). */
export interface ProviderRefund {
  id: string;
  payment: string;
  amount: number;
  /** The currency of the amount, ISO 4217, as the provider answers it (ADR 86). */
  currency: string;
  reference: string;
  status: string;
}

/** The payout as the provider answers it, as it is: the payout aggregate checks it, and nothing here decides a rule (ADR 37). */
export interface ProviderPayout {
  id: string;
  account: string;
  amount: number;
  /** The currency of the amount, ISO 4217, as the provider answers it (ADR 86). */
  currency: string;
  reference: string;
  status: string;
}

/** A movement of money as the provider's transactions of a day list it (request 26): money in positive, out negative. */
export interface ProviderTransaction {
  id: string;
  type: string;
  amount: number;
  /** The currency of the movement, ISO 4217; `EUR` when the provider names none (ADR 86). */
  currency: string;
  reference: string;
  object: string;
  at: string;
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
    /** The currency of the amount, ISO 4217: OpenStay always sends it (ADR 86). */
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayment>>;

  /**
   * Asks for the refund of `amount` (cents) of the provider payment `payment`, under `reference`, which is the booking's id: the whole
   * payment, when a booking that lapsed is paid late (ADR 34). A refusal, a silence or an answer that cannot be read is a failed Result.
   */
  refund(request: {
    payment: string;
    amount: number;
    /** The currency of the amount, ISO 4217: OpenStay always sends it (ADR 86). */
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderRefund>>;

  /**
   * Pays `amount` (cents) to the host's payout account `account`, under `reference`, which is the booking's id (ADR 37). The same
   * `idempotencyKey` sent again gives the first payout again, never a second one. The provider refuses an account that is not enabled.
   */
  payout(request: {
    account: string;
    amount: number;
    /** The currency of the amount, ISO 4217: OpenStay always sends it (ADR 86). */
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayout>>;

  /**
   * The fee the provider's published schedule gives a payment of `amount` in `currency`, in that currency's minor unit (feature 90).
   * A refusal, a silence or an answer that cannot be read is a failed Result.
   */
  fee(request: { amount: number; currency: string }): Promise<IResult<number>>;

  /**
   * The transactions the provider made on `date` (YYYY-MM-DD), as it lists them: what reconciliation compares with the ledger
   * (ADR 41). A refusal, a silence or an answer that cannot be read is a failed Result.
   */
  transactions(request: { date: string }): Promise<IResult<ProviderTransaction[]>>;
}
