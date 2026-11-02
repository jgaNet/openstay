/** Where a payout account stands at the provider: `pending` until the provider says it is `enabled` or `disabled`. */
export const PAYOUT_STATUSES = ['pending', 'enabled', 'disabled'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

/** The account the provider opened, as it answered. */
export interface ProviderAccount {
  readonly id: string;
  readonly status: PayoutStatus;
  readonly onboardingUrl: string;
}

/** Thrown when the provider did not open the account: it failed, did not answer in time, or answered with no account. */
export class ProviderError extends Error {}

/** How long the provider has to answer one request before that counts as a failure. */
export const PROVIDER_ANSWER_TIMEOUT_MS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPayoutStatus(value: unknown): value is PayoutStatus {
  return (PAYOUT_STATUSES as readonly unknown[]).includes(value);
}

/** The payment the provider opened, as it answered: its id and the page the traveller pays at. */
export interface ProviderPayment {
  readonly id: string;
  readonly payUrl: string;
}

/** The refund the provider opened, as it answered: it is `pending` until the provider says otherwise. */
export interface ProviderRefund {
  readonly id: string;
  readonly status: 'pending';
}

/** The payout the provider opened, as it answered: it is `pending` until the provider says otherwise. */
export interface ProviderPayout {
  readonly id: string;
  readonly amount: number;
  readonly status: 'pending';
}

/** The payment provider's API, at `url`, with the key `key` as the bearer token of every request. */
export class PaymentProvider {
  private readonly url: string;

  constructor(
    url: string,
    private readonly key: string,
  ) {
    this.url = url.replace(/\/+$/, '');
  }

  /**
   * Asks the provider to open an account for `reference`, which the provider gives back and never mixes up. The same
   * `idempotencyKey` sent again gets the account opened first, not a second one.
   */
  async openAccount(reference: string, idempotencyKey: string): Promise<ProviderAccount> {
    const answer = await this.post('/accounts', { reference }, idempotencyKey);
    if (
      !isRecord(answer) ||
      typeof answer.id !== 'string' ||
      !isPayoutStatus(answer.status) ||
      typeof answer.onboardingUrl !== 'string'
    ) {
      throw new ProviderError('the payment provider answered without an account');
    }
    return { id: answer.id, status: answer.status, onboardingUrl: answer.onboardingUrl };
  }

  /**
   * Asks the provider for a payment of `amount` cents for the booking `reference`, which the provider gives back. The same
   * `idempotencyKey` sent again gets the payment made first, not a second one.
   */
  async createPayment(amount: number, reference: string, idempotencyKey: string): Promise<ProviderPayment> {
    const answer = await this.post('/payments', { amount, reference }, idempotencyKey);
    if (
      !isRecord(answer) ||
      typeof answer.id !== 'string' ||
      answer.status !== 'requires_payment' ||
      typeof answer.payUrl !== 'string'
    ) {
      throw new ProviderError('the payment provider answered without a payment');
    }
    return { id: answer.id, payUrl: answer.payUrl };
  }

  /**
   * Asks the provider to refund `amount` cents of the payment `payment` (the provider's id of it), for the booking
   * `reference`. The same `idempotencyKey` sent again gets the refund opened first, not a second one. A refusal, such as an
   * amount more than what is left to refund, is a `ProviderError`.
   */
  async refund(payment: string, amount: number, reference: string, idempotencyKey: string): Promise<ProviderRefund> {
    const answer = await this.post('/refunds', { payment, amount, reference }, idempotencyKey);
    if (!isRecord(answer) || typeof answer.id !== 'string' || answer.status !== 'pending') {
      throw new ProviderError('the payment provider answered without a refund');
    }
    return { id: answer.id, status: 'pending' };
  }

  /**
   * Asks the provider to pay `amount` cents to the payout account `account` (the provider's id of it), for the booking
   * `reference`. The same `idempotencyKey` sent again gets the payout made first, not a second one. A refusal, such as an
   * account that is not enabled, is a `ProviderError`.
   */
  async payout(account: string, amount: number, reference: string, idempotencyKey: string): Promise<ProviderPayout> {
    const answer = await this.post('/payouts', { account, amount, reference }, idempotencyKey);
    if (
      !isRecord(answer) ||
      typeof answer.id !== 'string' ||
      typeof answer.amount !== 'number' ||
      !Number.isInteger(answer.amount) ||
      answer.status !== 'pending'
    ) {
      throw new ProviderError('the payment provider answered without a payout');
    }
    return { id: answer.id, amount: answer.amount, status: 'pending' };
  }

  /** Posts `body` to `path` with the key as the idempotency key, and reads the JSON answer, whatever it is. */
  private async post(path: string, body: unknown, idempotencyKey: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.url}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.key}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(PROVIDER_ANSWER_TIMEOUT_MS),
      });
    } catch {
      throw new ProviderError('the payment provider did not answer');
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new ProviderError(`the payment provider answered ${response.status}`);
    }
    try {
      return await response.json();
    } catch {
      throw new ProviderError('the payment provider answered with something that is not JSON');
    }
  }
}
