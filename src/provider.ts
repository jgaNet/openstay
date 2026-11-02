import { createHmac, timingSafeEqual } from 'node:crypto';

export type Json = Record<string, unknown>;

/** What the provider answered: its status and its body, or status 0 when it could not be reached. */
export interface ProviderAnswer {
  status: number;
  body: Json;
}

const TIMEOUT_MS = 5000;

/**
 * The payment provider of request 26, at `url` with `key`. Every `POST` carries an idempotency key, so
 * that asking again (after a crash, or from a second server) gets the first answer and nothing more.
 */
export function paymentProvider(url: string | undefined, key: string | undefined) {
  const call = async (method: string, path: string, body?: Json, idempotencyKey?: string): Promise<ProviderAnswer> => {
    if (!url) return { status: 0, body: { error: 'no provider configured' } };
    try {
      const response = await fetch(`${url.replace(/\/$/, '')}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${key ?? ''}`,
          ...(body !== undefined && { 'content-type': 'application/json' }),
          ...(idempotencyKey && { 'idempotency-key': idempotencyKey }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await response.text();
      let parsed: Json = {};
      try {
        parsed = text ? (JSON.parse(text) as Json) : {};
      } catch {
        parsed = { error: text };
      }
      return { status: response.status, body: parsed };
    } catch {
      return { status: 0, body: { error: 'unreachable' } };
    }
  };
  return {
    configured: url !== undefined,
    post: (path: string, body: Json, idempotencyKey: string) => call('POST', path, body, idempotencyKey),
    get: (path: string) => call('GET', path),
  };
}

export type PaymentProvider = ReturnType<typeof paymentProvider>;

/** How old a webhook may be, in seconds, and still be believed (request 26). */
const TOLERANCE_SECONDS = 300;

/**
 * Whether a webhook's `Provider-Signature` (`t=<unix seconds>,v1=<hex>`) is the HMAC-SHA256 of
 * `<t>.<body>` keyed with `secret`, made less than five minutes ago.
 */
export function signedBy(secret: string | undefined, header: unknown, body: string, now = Date.now()): boolean {
  if (!secret || typeof header !== 'string') return false;
  const parts = new Map(
    header.split(',').map(part => {
      const at = part.indexOf('=');
      return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as const;
    }),
  );
  const timestamp = parts.get('t');
  const signature = parts.get('v1');
  if (!timestamp || !/^\d+$/.test(timestamp) || !signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  if (Math.floor(now / 1000) - Number(timestamp) > TOLERANCE_SECONDS) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}
