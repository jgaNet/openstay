import { IResult, Result } from '@Architecture/Domain';

import { PaymentProviderUnavailable, ProviderOutcome } from '@Contexts/Payments/Application/PaymentExceptions';

/** A value Stripe's form encoding takes: nested objects and arrays become `key[sub]` and `key[0]`. */
export type StripeParams = {
  [key: string]: string | number | boolean | undefined | string[] | StripeParams | StripeParams[];
};

/** An object as Stripe answers it: read field by field, never trusted as a type. */
export type StripeObject = Record<string, unknown>;

/**
 * The version of Stripe's API every request is read and answered in, whatever the account's own default is (an account opened in
 * 2020 still defaults to 2020-03-02): the shapes this client reads (`latest_charge`, the search of payment intents) are this version's.
 * The webhook endpoints are created at the same version, so that the events they carry have the same shapes.
 */
export const STRIPE_API_VERSION = '2024-06-20';

/** How many keys a request walks past certain refusals Stripe replays before it answers the last refusal as it is. */
const MAX_IDEMPOTENT_ATTEMPTS = 10;

/**
 * Where the client notes each request it sends under an idempotency key, and what it was answered (ADR 206): beside any transaction,
 * so a request that reached the provider stays known whatever the command around it does. `sending` answers `held` for a request still
 * with no certain answer 23 hours after it was first sent: the provider forgets a key after 24, and the request is not sent again.
 */
export interface ProviderRequestJournal {
  sending(key: string, method: string, path: string): Promise<'send' | 'held'>;
  answered(key: string, outcome: 'succeeded' | 'refused' | 'unreachable' | 'ambiguous'): Promise<void>;
}

/** The fetch this client sends with: the platform's by default, a fake one in the specs. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Stripe's REST API, as far as Akoste uses it (docs/brief.md §4.7, ADR 31): form-encoded requests with the secret key, an idempotency key on every
 * request that creates something, and an answer that is a failed Result when Stripe refuses, is silent or cannot be reached.
 */
export class StripeApi {
  constructor(
    private readonly secretKey: string,
    private readonly fetcher: Fetch = (url, init) => fetch(url, init),
    private readonly baseUrl = 'https://api.stripe.com',
    private readonly timeoutMs = 10000,
    private readonly journal: ProviderRequestJournal | null = null,
  ) {}

  post(path: string, params: StripeParams, idempotencyKey?: string): Promise<IResult<StripeObject>> {
    return this.#send('POST', path, params, idempotencyKey);
  }

  get(path: string, params: StripeParams = {}): Promise<IResult<StripeObject>> {
    return this.#send('GET', path, params);
  }

  /**
   * A request with an idempotency key that Stripe refused is a refusal Stripe keeps under that key for a day, and answers again,
   * replayed, to every retry: a payout account refused before the platform was verified would stay refused after. So a certain
   * refusal (a 4xx: Stripe did nothing) that comes back replayed is asked again under the key's next attempt (`key:2`, `key:3`…),
   * which Stripe never saw or answers with what it did under it: the walk never makes a second account, transfer or refund, since an
   * attempt that succeeded is answered again as it succeeded, and it stops at the first answer that is not a replayed refusal.
   * A key Stripe already holds for other parameters (an `idempotency_error`: the account was first asked with other capabilities,
   * ADR 152) is spent the same way, and walked past alike: what Stripe did under it was another request, never this one.
   * Nothing else is walked past (ADR 199): a 5xx Stripe replays, a 429, no answer or an answer that cannot be read leave unknown, or
   * undone, what Stripe did under the key, so the request is only ever made again under that same key, which Stripe answers with what
   * it did; a new key there could refund, pay out or hold a second time.
   */
  async #send(
    method: 'GET' | 'POST',
    path: string,
    params: StripeParams,
    idempotencyKey?: string,
  ): Promise<IResult<StripeObject>> {
    let answer = await this.#attempt(method, path, params, idempotencyKey);
    for (let attempt = 2; idempotencyKey && answer.replayedRefusal && attempt <= MAX_IDEMPOTENT_ATTEMPTS; attempt++) {
      answer = await this.#attempt(method, path, params, `${idempotencyKey}:${attempt}`);
    }
    return answer.result;
  }

  /**
   * One request, journaled when it carries a key (ADR 206): noted before it is sent, and its answer after; a request held past 23 hours
   * with no certain answer is not sent, and answers as ambiguous, the money it may have moved for an administrator to reconcile.
   */
  async #attempt(
    method: 'GET' | 'POST',
    path: string,
    params: StripeParams,
    idempotencyKey?: string,
  ): Promise<{ result: IResult<StripeObject>; replayedRefusal: boolean }> {
    if (!idempotencyKey || !this.journal) return this.#request(method, path, params, idempotencyKey);
    if ((await this.journal.sending(idempotencyKey, method, path)) === 'held') {
      return {
        result: Result.fail(
          new PaymentProviderUnavailable(
            'The request has had no certain answer for 23 hours: it is held for an administrator to reconcile',
            'ambiguous',
          ),
        ),
        replayedRefusal: false,
      };
    }
    const answer = await this.#request(method, path, params, idempotencyKey);
    const outcome = answer.result.isSuccess()
      ? 'succeeded'
      : ((answer.result.error as PaymentProviderUnavailable).outcome ?? 'ambiguous');
    await this.journal.answered(idempotencyKey, outcome);
    return answer;
  }

  async #request(
    method: 'GET' | 'POST',
    path: string,
    params: StripeParams,
    idempotencyKey?: string,
  ): Promise<{ result: IResult<StripeObject>; replayedRefusal: boolean }> {
    const fail = (reason: string, outcome: ProviderOutcome) =>
      Result.fail(new PaymentProviderUnavailable(reason, outcome));
    const form = encode(params);
    const url = `${this.baseUrl}${path}${method === 'GET' && form ? `?${form}` : ''}`;
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.secretKey}`,
      'stripe-version': STRIPE_API_VERSION,
    };
    if (method === 'POST') headers['content-type'] = 'application/x-www-form-urlencoded';
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    try {
      const response = await this.fetcher(url, {
        method,
        headers,
        body: method === 'POST' ? form : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) {
        const error = (body as { error?: { message?: unknown; type?: unknown } } | null)?.error;
        const message = error?.message;
        const outcome = outcomeOf(response.status);
        return {
          result: fail(
            `Stripe answered ${response.status}${typeof message === 'string' ? `: ${message}` : ''}`,
            outcome,
          ),
          replayedRefusal:
            outcome === 'refused' &&
            (response.headers.get('idempotent-replayed') === 'true' || error?.type === 'idempotency_error'),
        };
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return { result: fail('Stripe answered something that is not an object', 'ambiguous'), replayedRefusal: false };
      }
      return { result: Result.ok(body as StripeObject), replayedRefusal: false };
    } catch (error) {
      return {
        result: fail(error instanceof Error ? error.message : 'no answer', 'ambiguous'),
        replayedRefusal: false,
      };
    }
  }
}

/**
 * What an answer that is not a success says Stripe did (ADR 199): a 429 (too many requests) and a 409 (a request under the same key
 * still in progress) did nothing, and may be asked again under the same key; any other 4xx is a refusal Stripe keeps under the key;
 * a 5xx leaves unknown what Stripe did.
 */
export function outcomeOf(status: number): ProviderOutcome {
  if (status === 429 || status === 409) return 'unreachable';
  if (status >= 400 && status < 500) return 'refused';
  return 'ambiguous';
}

/** Stripe's form encoding: `a[b][0][c]=v`, keys and values escaped, undefined left out. */
export function encode(params: StripeParams, prefix = ''): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((item: string | StripeParams, index: number) =>
        parts.push(
          typeof item === 'string'
            ? `${encodeURIComponent(`${name}[${index}]`)}=${encodeURIComponent(item)}`
            : encode(item, `${name}[${index}]`),
        ),
      );
    } else if (typeof value === 'object') {
      parts.push(encode(value, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.filter(part => part !== '').join('&');
}

/** A field of a Stripe object, read as a string, or undefined. */
export function text(object: unknown, key: string): string | undefined {
  const value = (object as StripeObject | null | undefined)?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** A field of a Stripe object, read as a number, or undefined. */
export function amount(object: unknown, key: string): number | undefined {
  const value = (object as StripeObject | null | undefined)?.[key];
  return typeof value === 'number' ? value : undefined;
}

/** A nested Stripe object (an expanded field, `metadata`, `data.object`), or an empty one. */
export function child(object: unknown, key: string): StripeObject {
  const value = (object as StripeObject | null | undefined)?.[key];
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as StripeObject) : {};
}
