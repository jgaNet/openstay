import { Refusal } from '../errors';
import { Currency, CURRENCIES } from '../listings/currencies';

/** The statuses a payout account can have at the payment provider. */
export const ACCOUNT_STATUSES = ['pending', 'enabled', 'disabled'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export function isAccountStatus(value: unknown): value is AccountStatus {
  return typeof value === 'string' && (ACCOUNT_STATUSES as readonly string[]).includes(value);
}

/** An account as the payment provider answers it: its id there, its status, and where the host finishes onboarding. */
export interface ProviderAccount {
  id: string;
  status: AccountStatus;
  onboardingUrl: string;
}

/** A payment as the provider answers its creation: its id there, the address where the traveller pays it, and its currency. */
export interface ProviderPayment {
  id: string;
  payUrl: string;
  currency: Currency;
}

/** A refund as the provider answers its creation: its id there, and its currency, the payment's. */
export interface ProviderRefund {
  id: string;
  currency: Currency;
}

/** A payout as the provider answers its creation: its id there, and its currency. It starts `pending`. */
export interface ProviderPayout {
  id: string;
  currency: Currency;
}

/** The kinds of transaction the provider reports: a payment (`charge`), its `fee`, a `refund`, a `payout`, or a `dispute`. */
export const TRANSACTION_TYPES = ['charge', 'fee', 'refund', 'payout', 'dispute'] as const;
export type ProviderTransactionType = (typeof TRANSACTION_TYPES)[number];

export function isTransactionType(value: unknown): value is ProviderTransactionType {
  return typeof value === 'string' && (TRANSACTION_TYPES as readonly string[]).includes(value);
}

/**
 * A transaction as the provider reports it for a day: its own id, its kind, its signed amount in the currency's minor unit (money
 * in positive, money out negative), its currency, the reference it was made with (the booking's id), the provider object it
 * belongs to, and when it happened.
 */
export interface ProviderTransaction {
  id: string;
  type: ProviderTransactionType;
  amount: number;
  currency: Currency;
  reference: string;
  object: string;
  at: string;
}

/** The longest the provider may take to answer one request, in milliseconds. */
const PROVIDER_TIMEOUT_MS = 10_000;

const UNAVAILABLE = 'the payment provider did not answer, try again';

/** Checks the provider's address (`PAYMENT_PROVIDER_URL`): an http or https address. Returns it. */
export function checkPaymentProviderUrl(url: string): string {
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    throw new Error('PAYMENT_PROVIDER_URL is an http or https address');
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('PAYMENT_PROVIDER_URL is an http or https address');
  }
  return url;
}

/**
 * The payment provider's API, as the application calls it. Every request carries the provider's key. A request the provider
 * does not answer with a 2xx, or answers with something that is not what the API says, is refused as unavailable: the caller
 * may try again.
 */
export class PaymentProvider {
  private readonly base: string;

  constructor(
    url: string,
    private readonly key: string,
  ) {
    this.base = url.replace(/\/+$/, '');
  }

  /**
   * Opens an account for `reference` (the host's id) at the provider. The `idempotencyKey` is sent with it, so asking again
   * with the same key gives the account the first answer opened, and never a second one.
   */
  async openAccount(reference: string, idempotencyKey: string): Promise<ProviderAccount> {
    const answer = await this.call('POST', '/accounts', { reference }, idempotencyKey);
    return accountOf(answer);
  }

  /**
   * Asks the provider for a payment of `amount` in `currency` (the currency's minor unit) with `reference` (the booking's id). The
   * `idempotencyKey` is sent with it, so asking again with the same key gives the payment the first answer made, and never a
   * second payment.
   */
  async createPayment(
    amount: number,
    currency: Currency,
    reference: string,
    idempotencyKey: string,
  ): Promise<ProviderPayment> {
    const answer = await this.call('POST', '/payments', { amount, currency, reference }, idempotencyKey);
    return paymentOf(answer);
  }

  /**
   * Asks the provider to refund `amount` of its payment `payment` (the provider's id), in `currency` (the payment's), with
   * `reference` (the booking's id). The `idempotencyKey` is sent with it, so asking again with the same key gives the refund the
   * first answer made, and never a second refund. A refund the provider refuses (for an amount over what is left to refund, or
   * another currency than the payment's, say) is unavailable.
   */
  async createRefund(
    payment: string,
    amount: number,
    currency: Currency,
    reference: string,
    idempotencyKey: string,
  ): Promise<ProviderRefund> {
    const answer = await this.call('POST', '/refunds', { payment, amount, currency, reference }, idempotencyKey);
    return refundOf(answer);
  }

  /**
   * Asks the provider to pay `amount` in `currency` to `account` (the provider's id of a payout account), with `reference` (the
   * booking's id, or the payout's own id for a weekly payout). The `idempotencyKey` is sent with it, so asking again with the same
   * key gives the payout the first answer made, and never a second payout. The provider refuses an account that is not enabled,
   * which is unavailable here.
   */
  async createPayout(
    account: string,
    amount: number,
    currency: Currency,
    reference: string,
    idempotencyKey: string,
  ): Promise<ProviderPayout> {
    const answer = await this.call('POST', '/payouts', { account, amount, currency, reference }, idempotencyKey);
    return payoutOf(answer);
  }

  /**
   * The provider's fee for a payment of `amount` in `currency` (the currency's minor unit), from its published schedule (request 90).
   * Any answer that is not a whole number of cents, or a provider that does not answer, is unavailable.
   */
  async fee(amount: number, currency: Currency): Promise<number> {
    const answer = await this.call(
      'GET',
      `/fees?${new URLSearchParams({ amount: String(amount), currency })}`,
      undefined,
    );
    return feeOf(answer);
  }

  /**
   * The transactions the provider made on `date` (a `YYYY-MM-DD` day), in the order it reports them. Any answer that is not a list
   * of transactions as the API says is unavailable, as the other calls.
   */
  async transactions(date: string): Promise<ProviderTransaction[]> {
    const answer = await this.call('GET', `/transactions?${new URLSearchParams({ date })}`, undefined);
    return transactionsOf(answer);
  }

  private async call(method: string, path: string, body: unknown, idempotencyKey?: string): Promise<unknown> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.key}`, accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (idempotencyKey !== undefined) headers['idempotency-key'] = idempotencyKey;
    let response: Response;
    try {
      response = await fetch(`${this.base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
    } catch {
      throw new Refusal(424, UNAVAILABLE);
    }
    const text = await response.text();
    if (!response.ok) {
      throw new Refusal(424, UNAVAILABLE);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Refusal(424, UNAVAILABLE);
    }
  }
}

/** Reads an account out of the provider's answer. Anything the API does not say is unavailable, not stored. */
function accountOf(value: unknown): ProviderAccount {
  const answer = value as Partial<Record<keyof ProviderAccount, unknown>> | null;
  if (typeof answer !== 'object' || answer === null) {
    throw new Refusal(424, UNAVAILABLE);
  }
  if (typeof answer.id !== 'string' || !isAccountStatus(answer.status) || typeof answer.onboardingUrl !== 'string') {
    throw new Refusal(424, UNAVAILABLE);
  }
  return { id: answer.id, status: answer.status, onboardingUrl: answer.onboardingUrl };
}

/** Whether a value is a currency the application knows: one of `CURRENCIES`. */
function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

/** Reads a payment out of the provider's answer. Anything the API does not say is unavailable, not stored. */
function paymentOf(value: unknown): ProviderPayment {
  const answer = value as Partial<Record<keyof ProviderPayment, unknown>> | null;
  if (typeof answer !== 'object' || answer === null) {
    throw new Refusal(424, UNAVAILABLE);
  }
  if (typeof answer.id !== 'string' || typeof answer.payUrl !== 'string' || !isCurrency(answer.currency)) {
    throw new Refusal(424, UNAVAILABLE);
  }
  return { id: answer.id, payUrl: answer.payUrl, currency: answer.currency };
}

/** Reads a refund out of the provider's answer. Anything the API does not say is unavailable, not stored. */
function refundOf(value: unknown): ProviderRefund {
  const answer = value as Partial<Record<keyof ProviderRefund, unknown>> | null;
  if (typeof answer !== 'object' || answer === null || typeof answer.id !== 'string' || !isCurrency(answer.currency)) {
    throw new Refusal(424, UNAVAILABLE);
  }
  return { id: answer.id, currency: answer.currency };
}

/** Reads a payout out of the provider's answer: its id, its currency, and a status of `pending`. Anything else is unavailable, not stored. */
function payoutOf(value: unknown): ProviderPayout {
  const answer = value as { id?: unknown; status?: unknown; currency?: unknown } | null;
  if (
    typeof answer !== 'object' ||
    answer === null ||
    typeof answer.id !== 'string' ||
    answer.status !== 'pending' ||
    !isCurrency(answer.currency)
  ) {
    throw new Refusal(424, UNAVAILABLE);
  }
  return { id: answer.id, currency: answer.currency };
}

/** Reads a fee out of the provider's answer: `{ fee }`, a whole number of cents, 0 or more. Anything else is unavailable. */
function feeOf(value: unknown): number {
  const answer = value as { fee?: unknown } | null;
  if (
    typeof answer !== 'object' ||
    answer === null ||
    !Number.isSafeInteger(answer.fee) ||
    (answer.fee as number) < 0
  ) {
    throw new Refusal(424, UNAVAILABLE);
  }
  return answer.fee as number;
}

/** Reads the transactions out of the provider's answer. Anything the API does not say is unavailable, not used. */
function transactionsOf(value: unknown): ProviderTransaction[] {
  if (!Array.isArray(value)) {
    throw new Refusal(424, UNAVAILABLE);
  }
  return value.map(item => {
    const answer = item as Partial<Record<keyof ProviderTransaction, unknown>> | null;
    if (
      typeof answer !== 'object' ||
      answer === null ||
      typeof answer.id !== 'string' ||
      !isTransactionType(answer.type) ||
      typeof answer.amount !== 'number' ||
      !Number.isInteger(answer.amount) ||
      !isCurrency(answer.currency) ||
      typeof answer.reference !== 'string' ||
      typeof answer.object !== 'string' ||
      typeof answer.at !== 'string'
    ) {
      throw new Refusal(424, UNAVAILABLE);
    }
    return {
      id: answer.id,
      type: answer.type,
      amount: answer.amount,
      currency: answer.currency,
      reference: answer.reference,
      object: answer.object,
      at: answer.at,
    };
  });
}
