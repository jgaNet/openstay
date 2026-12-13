import { IResult } from '@Architecture/Domain';

/** The account as the provider answers it, as it is: the aggregate checks it, and nothing here decides a rule. */
export interface ProviderAccount {
  id: string;
  status: string;
  onboardingUrl: string;
}

/**
 * How a host completes and manages their account in Port Ouvert's own page: a short-lived session of the provider's embedded
 * components (Stripe Connect's Account Session, its client secret single-use and soon expired), or, from a provider that has none,
 * the link to its onboarding page (the payouts-page storm).
 */
export type ProviderPayoutSession =
  | { kind: 'embedded'; publishableKey: string; clientSecret: string; expiresAt: string; components: string[] }
  | { kind: 'link'; url: string };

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

/**
 * A monthly donation's subscription as the provider answers it when it is opened, as it is: the subscription aggregate checks it (ADR
 * 139). `id` is what the provider opened (Stripe's Checkout Session), `payUrl` the page its first month is paid at.
 */
export interface ProviderSubscription {
  id: string;
  status: string;
  payUrl: string;
}

/**
 * A card check as the provider answers it when it is opened, as it is: the card check aggregate checks it (the free-hosting storm). `id`
 * is what the provider opened (Stripe's Checkout Session in setup mode), `checkUrl` the page the card is verified on, never charged.
 */
export interface ProviderCardCheck {
  id: string;
  status: string;
  checkUrl: string;
}

/**
 * A deposit's hold as the provider answers it, as it is: the deposit aggregate checks it (the event-venues storm). `id` is the hold the
 * provider made (Stripe's PaymentIntent, captured by hand), `status` `held` when the amount is held on the card, `failed` when the card
 * refused it, with the provider's `reason`.
 */
export interface ProviderDepositHold {
  id: string;
  amount: number;
  currency: string;
  reference: string;
  status: string;
  reason?: string;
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
   * A new link to the page where the host completes the onboarding of the account `account`, opened under `reference` and
   * `idempotencyKey`. The provider's link is short-lived and serves once (Stripe's lives minutes), so a host who comes back is
   * given a new one each time, never the one the account was opened with.
   */
  onboardingLink(request: { account: string; reference: string; idempotencyKey: string }): Promise<IResult<string>>;

  /**
   * A session in which the host completes and manages the account `account` in Port Ouvert's page, asked each time the page is
   * opened and kept nowhere: the provider's embedded components where it has them, its onboarding link otherwise.
   */
  payoutSession(request: {
    account: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayoutSession>>;

  /**
   * Asks for a payment of `amount` (cents) under `reference`, which is the booking's id. The same `idempotencyKey` sent again gives
   * the first payment again, never a second one (ADR 32).
   */
  createPayment(request: {
    amount: number;
    /** The currency of the amount, ISO 4217: Port Ouvert always sends it (ADR 86). */
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderPayment>>;

  /**
   * Opens a subscription that takes `amount` (cents) every month under `reference` (`monthly-donation:<id>`), paid first on the page it
   * answers (ADR 139). The provider takes each month and retries one it could not take. The same `idempotencyKey` sent again gives the
   * first subscription again, never a second one.
   */
  createSubscription(request: {
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderSubscription>>;

  /**
   * Has the subscription `subscription` (an id `createSubscription` or a charge of it gave) take `amount` (cents) from the next month
   * on, with nothing prorated (ADR 139).
   */
  changeSubscriptionAmount(request: {
    subscription: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
  }): Promise<IResult<undefined>>;

  /**
   * Ends the subscription `subscription` at its donor's word: no month is taken after the one paid, and none is refunded; a page whose
   * first month is not paid is closed (ADR 139). Ending one already ended is no failure.
   */
  endSubscription(request: { subscription: string; idempotencyKey: string }): Promise<IResult<undefined>>;

  /**
   * Opens a page where a traveller's card is verified, never charged, under `reference` (`card-check:<account>`): what a free stay needs
   * (the free-hosting storm). The page sends the traveller back to `returnPath`, a path on Port Ouvert's site. The same `idempotencyKey`
   * sent again gives the first page again, never a second one.
   */
  createCardCheck(request: {
    reference: string;
    idempotencyKey: string;
    returnPath: string;
  }): Promise<IResult<ProviderCardCheck>>;

  /**
   * Holds `amount` on the card a traveller verified in the card check `cardCheck` (the provider's id of it), under `reference`
   * (`deposit:<booking id>`), without charging it: what an event venue's deposit is (the event-venues storm). A card that refuses the
   * hold is an answer, `failed`; a silence or an answer that cannot be read is a failed Result. The same `idempotencyKey` sent again
   * gives the first hold again, never a second one.
   */
  holdDeposit(request: {
    cardCheck: string;
    amount: number;
    currency: string;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<ProviderDepositHold>>;

  /** Lets go of the hold `hold`: nothing is taken from the card. Letting go of one already let go of is no failure. */
  releaseDeposit(request: { hold: string; idempotencyKey: string }): Promise<IResult<undefined>>;

  /**
   * Takes `amount` of the hold `hold`, no more than was held, and lets go of the rest (the event-venues storm): what an administrator
   * decided a damage costs. The same `idempotencyKey` sent again takes nothing more.
   */
  captureDeposit(request: {
    hold: string;
    amount: number;
    currency: string;
    idempotencyKey: string;
  }): Promise<IResult<undefined>>;

  /**
   * Asks for the refund of `amount` (cents) of the provider payment `payment`, under `reference`, which is the booking's id: the whole
   * payment, when a booking that lapsed is paid late (ADR 34). A refusal, a silence or an answer that cannot be read is a failed Result.
   */
  refund(request: {
    payment: string;
    amount: number;
    /** The currency of the amount, ISO 4217: Port Ouvert always sends it (ADR 86). */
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
    /** The currency of the amount, ISO 4217: Port Ouvert always sends it (ADR 86). */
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
