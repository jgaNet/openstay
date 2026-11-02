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

  private async post(path: string, body: unknown, idempotencyKey: string): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.key}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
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
