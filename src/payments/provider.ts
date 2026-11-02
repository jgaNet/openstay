import { HttpError } from '../http';

/** What the payment provider says a payout account is. */
export const PAYOUT_ACCOUNT_STATUSES = ['pending', 'enabled', 'disabled'] as const;
export type PayoutAccountStatus = (typeof PAYOUT_ACCOUNT_STATUSES)[number];

/** Whether a value is one of the statuses the provider gives an account. */
export function isPayoutAccountStatus(value: unknown): value is PayoutAccountStatus {
  return (PAYOUT_ACCOUNT_STATUSES as readonly unknown[]).includes(value);
}

/** How long the provider has to answer one request. A request it does not answer in time has failed. */
const PROVIDER_TIMEOUT_MS = 10_000;

/** A payout account as the provider opened it. */
export interface ProviderAccount {
  id: string;
  status: PayoutAccountStatus;
  onboardingUrl: string;
}

/** A payment as the provider opened it: its id, and the page the traveller pays on, as the provider gave them. */
export interface ProviderPayment {
  id: string;
  payUrl: string;
}

/** What the provider says a refund is. */
export const REFUND_STATUSES = ['pending', 'succeeded', 'failed'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** A refund as the provider opened it: its id, the payment it refunds, the amount in cents, the reference and its status. */
export interface ProviderRefund {
  id: string;
  payment: string;
  amount: number;
  reference: string;
  status: RefundStatus;
}

/** The provider's answer to a request for a refund: see `PaymentProvider.requestRefund`. */
export type RefundAnswer = { kind: 'accepted'; refund: ProviderRefund } | { kind: 'refused' } | { kind: 'unanswered' };

/** What the provider says a payout is. */
export const PAYOUT_STATUSES = ['pending', 'paid', 'failed'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

/** A payout as the provider opened it: its id, the account it pays, the amount in cents, the reference and its status. */
export interface ProviderPayout {
  id: string;
  account: string;
  amount: number;
  reference: string;
  status: PayoutStatus;
}

/** The provider's answer to a request for a payout: see `PaymentProvider.createPayout`. */
export type PayoutAnswer = { kind: 'accepted'; payout: ProviderPayout } | { kind: 'refused' } | { kind: 'unanswered' };

/** The kinds of transaction the provider lists: a payment, the provider's fee for it, a refund, a payout, and a dispute. */
export const TRANSACTION_TYPES = ['charge', 'fee', 'refund', 'payout', 'dispute'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/**
 * A transaction the provider lists for a day: its id, its type, its amount in cents (money in positive, money out negative),
 * and the reference it is for.
 */
export interface ProviderTransaction {
  id: string;
  type: TransactionType;
  amount: number;
  reference: string;
}

/** What a request to the provider was answered with: the body of an answer that succeeded, or the reason there was none. */
type Reply = { kind: 'answered'; answer: unknown } | { kind: 'refused' } | { kind: 'unanswered' };

/** The refusal for a provider that did not answer, or answered with something the application cannot read. */
function providerUnavailable(): HttpError {
  return new HttpError(502, 'the payment provider did not answer, try again later');
}

/**
 * The payment provider's API, as OpenStay uses it. Every request carries the provider key. A `POST` carries an
 * `Idempotency-Key`: the provider answers the same key with its first answer again, so a request repeated after a
 * failure opens nothing new.
 */
export class PaymentProvider {
  /** `baseUrl` has no trailing slash. */
  constructor(
    private readonly baseUrl: string,
    private readonly key: string,
  ) {}

  /** Opens a payout account for `reference`, which the provider keeps and gives back. */
  async openAccount(reference: string, idempotencyKey: string): Promise<ProviderAccount> {
    const answer = await this.post('/accounts', { reference }, idempotencyKey);
    return parseAccount(answer);
  }

  /**
   * Opens a payment of `amount` cents for `reference`, a booking's id, which the provider keeps and gives back. The
   * answer must be the payment asked for, still to be paid: anything else is a provider that did not answer.
   */
  async createPayment(amount: number, reference: string, idempotencyKey: string): Promise<ProviderPayment> {
    const answer = await this.post('/payments', { amount, reference }, idempotencyKey);
    return parsePayment(answer, amount, reference);
  }

  /**
   * Asks the provider to refund `amount` cents of `payment`, a payment's id, for `reference`, a booking's id. The answer is
   * `accepted` with the refund the provider opened; `refused` when the provider answered with a client error (4xx), which
   * says the request itself was not granted; and `unanswered` when there is no usable answer: no answer in time, a server
   * error, which may come after the provider acted, or an answer that is not the refund asked for. Only `refused` calls for
   * a new key, so an `unanswered` request is sent again with the same key, and the provider answers it with its first answer.
   */
  async requestRefund(
    payment: string,
    amount: number,
    reference: string,
    idempotencyKey: string,
  ): Promise<RefundAnswer> {
    const reply = await this.ask('/refunds', { payment, amount, reference }, idempotencyKey);
    if (reply.kind !== 'answered') {
      return reply;
    }
    const refund = parseRefund(reply.answer, payment, amount, reference);
    return refund === undefined ? { kind: 'unanswered' } : { kind: 'accepted', refund };
  }

  /**
   * Asks the provider to pay `amount` cents to `account`, a payout account's id, for `reference`, a booking's id. The answer
   * is `accepted` with the payout the provider opened; `refused` when the provider answered with a client error (4xx), which
   * says the payout was not made, as when the account is not enabled; and `unanswered` when there is no usable answer, which
   * is sent again with the same key. Only `refused` calls for a new one.
   */
  async createPayout(
    account: string,
    amount: number,
    reference: string,
    idempotencyKey: string,
  ): Promise<PayoutAnswer> {
    const reply = await this.ask('/payouts', { account, amount, reference }, idempotencyKey);
    if (reply.kind !== 'answered') {
      return reply;
    }
    const payout = parsePayout(reply.answer, account, amount, reference);
    return payout === undefined ? { kind: 'unanswered' } : { kind: 'accepted', payout };
  }

  /**
   * The transactions the provider lists for `date`, a `YYYY-MM-DD` day, in the order it gives them. An answer that is not a list
   * of transactions, or no answer in time, or a failed one, is a provider that did not answer: the request is refused with `502`.
   */
  async listTransactions(date: string): Promise<ProviderTransaction[]> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/transactions?${new URLSearchParams({ date })}`, {
        headers: { authorization: `Bearer ${this.key}` },
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
    } catch {
      throw providerUnavailable();
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw providerUnavailable();
    }
    let answer: unknown;
    try {
      answer = await response.json();
    } catch {
      throw providerUnavailable();
    }
    return parseTransactions(answer);
  }

  /**
   * One `POST`, classified: `answered` with the body when the provider answered with success, `refused` for a client error
   * (4xx), and `unanswered` for no answer in time, a server error (which may come after the provider acted), or a body that
   * is not JSON.
   */
  private async ask(path: string, body: unknown, idempotencyKey: string): Promise<Reply> {
    let response: Response;
    try {
      response = await this.send(path, body, idempotencyKey);
    } catch {
      return { kind: 'unanswered' };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      const clientError = response.status >= 400 && response.status < 500;
      return clientError ? { kind: 'refused' } : { kind: 'unanswered' };
    }
    try {
      return { kind: 'answered', answer: await response.json() };
    } catch {
      return { kind: 'unanswered' };
    }
  }

  private async post(path: string, body: unknown, idempotencyKey: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.send(path, body, idempotencyKey);
    } catch {
      throw providerUnavailable();
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw providerUnavailable();
    }
    try {
      return await response.json();
    } catch {
      throw providerUnavailable();
    }
  }

  /** One `POST` to the provider. It rejects when the request fails or gets no answer in time. */
  private send(path: string, body: unknown, idempotencyKey: string): Promise<Response> {
    return fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.key}`,
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  }
}

/** The transactions the provider answered with: a list, each with an id, a type the provider gives, an integer amount and a reference. */
function parseTransactions(answer: unknown): ProviderTransaction[] {
  if (!Array.isArray(answer)) {
    throw providerUnavailable();
  }
  return answer.map(item => {
    const fields = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
    const { id, type, amount, reference } = fields;
    if (
      typeof id !== 'string' ||
      !(TRANSACTION_TYPES as readonly unknown[]).includes(type) ||
      typeof amount !== 'number' ||
      !Number.isSafeInteger(amount) ||
      typeof reference !== 'string'
    ) {
      throw providerUnavailable();
    }
    return { id, type: type as TransactionType, amount, reference };
  });
}

/** The refund the provider answered with, if it is the one asked for and has a status the provider gives a refund. */
function parseRefund(answer: unknown, payment: string, amount: number, reference: string): ProviderRefund | undefined {
  const fields = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};
  const { id, status } = fields;
  if (
    typeof id !== 'string' ||
    fields.payment !== payment ||
    fields.amount !== amount ||
    fields.reference !== reference ||
    !(REFUND_STATUSES as readonly unknown[]).includes(status)
  ) {
    return undefined;
  }
  return { id, payment, amount, reference, status: status as RefundStatus };
}

/** The payout the provider answered with, if it is the one asked for and has a status the provider gives a payout. */
function parsePayout(answer: unknown, account: string, amount: number, reference: string): ProviderPayout | undefined {
  const fields = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};
  const { id, status } = fields;
  if (
    typeof id !== 'string' ||
    fields.account !== account ||
    fields.amount !== amount ||
    fields.reference !== reference ||
    !(PAYOUT_STATUSES as readonly unknown[]).includes(status)
  ) {
    return undefined;
  }
  return { id, account, amount, reference, status: status as PayoutStatus };
}

/** The account the provider answered with, if it has the shape the provider's API gives. */
function parseAccount(answer: unknown): ProviderAccount {
  const fields = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};
  const { id, status, onboardingUrl } = fields;
  if (typeof id !== 'string' || typeof onboardingUrl !== 'string' || !isPayoutAccountStatus(status)) {
    throw providerUnavailable();
  }
  return { id, status, onboardingUrl };
}

/** The payment the provider answered with, if it is the one asked for and still requires payment. */
function parsePayment(answer: unknown, amount: number, reference: string): ProviderPayment {
  const fields = typeof answer === 'object' && answer !== null ? (answer as Record<string, unknown>) : {};
  const { id, payUrl } = fields;
  if (
    typeof id !== 'string' ||
    typeof payUrl !== 'string' ||
    fields.amount !== amount ||
    fields.reference !== reference ||
    fields.status !== 'requires_payment'
  ) {
    throw providerUnavailable();
  }
  return { id, payUrl };
}

/**
 * The provider, from `PAYMENT_PROVIDER_URL` and `PAYMENT_PROVIDER_KEY`. Unset or blank URL means no provider: `undefined`.
 * A URL that is not http or https, or a URL without a key, stops the application from starting.
 */
export function paymentProviderFromEnvironment(
  url: string | undefined,
  key: string | undefined,
): PaymentProvider | undefined {
  if (url === undefined || url.trim() === '') {
    return undefined;
  }
  let protocol: string;
  try {
    protocol = new URL(url.trim()).protocol;
  } catch {
    throw new Error('PAYMENT_PROVIDER_URL must be an http or https URL');
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('PAYMENT_PROVIDER_URL must be an http or https URL');
  }
  if (key === undefined || key.trim() === '') {
    throw new Error('PAYMENT_PROVIDER_KEY is required when PAYMENT_PROVIDER_URL is set');
  }
  return new PaymentProvider(url.trim().replace(/\/+$/, ''), key.trim());
}
