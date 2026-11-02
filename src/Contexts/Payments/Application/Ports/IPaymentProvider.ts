import { IResult } from '@Architecture/Domain';

/** The account the provider opened: its id there, and where the host finishes the onboarding. */
export interface OpenedAccount {
  providerAccountId: string;
  onboardingUrl: string;
}

/** The payment the provider started: its id there, and where the traveller goes to pay it. */
export interface StartedPayment {
  providerPaymentId: string;
  payUrl: string;
}

/** The refund the provider took: its id there. */
export interface AskedRefund {
  providerRefundId: string;
}

/** The payout the provider took: its id there. */
export interface AskedPayout {
  providerPayoutId: string;
}

/**
 * A movement of money the provider made on a day: its id there, its type (`charge`, `fee`, `refund` or `payout`), its amount in cents
 * (money in positive, money out negative) and the `reference` it was asked with, which is the booking it is for.
 */
export interface ProviderTransaction {
  id: string;
  type: string;
  amount: number;
  reference: string;
  at: string;
}

/**
 * The payment provider, as Payments needs it and in Payments' words. The provider is the only one who knows what
 * happened to money; what it answers is proposed to the domain, never taken as decided. A provider that is not
 * configured, or does not answer, is a failed result.
 */
export interface IPaymentProvider {
  /**
   * Asks the provider to open an account for `reference`. The same `idempotencyKey` sent again gives the first answer
   * again, so that asking twice never opens two accounts.
   */
  openAccount(args: { reference: string; idempotencyKey: string }): Promise<IResult<OpenedAccount>>;

  /**
   * Asks the provider for a payment of `amount` (in cents) with `reference` as the booking it is for. The same
   * `idempotencyKey` sent again gives the first answer again, so that two asks at once make one payment.
   */
  /**
   * Asks the provider to give back `amount` (in cents) of a payment, with `reference` as the booking it was for. It answers the
   * refund's id there; the refund is pending until the provider says how it ended. The same `idempotencyKey` sent again gives
   * the first answer again, so that asking twice refunds once. A provider that refuses, or does not answer, is a failed result:
   * the refund stays owed, and is asked again.
   */
  refund(args: {
    providerPaymentId: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<AskedRefund>>;

  /**
   * Asks the provider to pay `amount` (in cents) to the host's payout `account`, with `reference` as the booking it pays for. It
   * answers the payout's id there; the payout is pending until the provider says it was paid. The same `idempotencyKey` sent
   * again gives the first answer again, so that asking twice pays once. An account the provider has not enabled is refused: a
   * failed result, and the payout stays owed until it is asked again (docs/adr/0035-payouts-once-per-booking.md).
   */
  payOut(args: {
    account: string;
    amount: number;
    reference: string;
    idempotencyKey: string;
  }): Promise<IResult<AskedPayout>>;

  startPayment(args: { amount: number; reference: string; idempotencyKey: string }): Promise<IResult<StartedPayment>>;

  /**
   * The movements of money the provider made on `date` (YYYY-MM-DD, UTC), as it says them. Read, never asked to change anything;
   * a provider that does not answer is a failed result (docs/adr/0039-reconciliation-and-its-administrators.md).
   */
  transactions(args: { date: string }): Promise<IResult<ProviderTransaction[]>>;
}
