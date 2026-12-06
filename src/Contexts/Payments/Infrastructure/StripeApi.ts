import { IResult, Result } from '@Architecture/Domain';

import { PaymentProviderUnavailable } from '@Contexts/Payments/Application/PaymentExceptions';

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

/** The fetch this client sends with: the platform's by default, a fake one in the specs. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Stripe's REST API, as far as OpenStay uses it (docs/brief.md §4.7, ADR 31): form-encoded requests with the secret key, an idempotency key on every
 * request that creates something, and an answer that is a failed Result when Stripe refuses, is silent or cannot be reached.
 */
export class StripeApi {
  constructor(
    private readonly secretKey: string,
    private readonly fetcher: Fetch = (url, init) => fetch(url, init),
    private readonly baseUrl = 'https://api.stripe.com',
    private readonly timeoutMs = 10000,
  ) {}

  post(path: string, params: StripeParams, idempotencyKey?: string): Promise<IResult<StripeObject>> {
    return this.#send('POST', path, params, idempotencyKey);
  }

  get(path: string, params: StripeParams = {}): Promise<IResult<StripeObject>> {
    return this.#send('GET', path, params);
  }

  async #send(
    method: 'GET' | 'POST',
    path: string,
    params: StripeParams,
    idempotencyKey?: string,
  ): Promise<IResult<StripeObject>> {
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
        const error = (body as { error?: { message?: unknown } } | null)?.error?.message;
        return Result.fail(
          new PaymentProviderUnavailable(
            `Stripe answered ${response.status}${typeof error === 'string' ? `: ${error}` : ''}`,
          ),
        );
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return Result.fail(new PaymentProviderUnavailable('Stripe answered something that is not an object'));
      }
      return Result.ok(body as StripeObject);
    } catch (error) {
      return Result.fail(new PaymentProviderUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }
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
