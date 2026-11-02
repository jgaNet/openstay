import { createHmac, timingSafeEqual } from 'node:crypto';
import { requireObject, requireString } from '../fields';
import { HttpError } from '../http';

/** How far a webhook's timestamp may be from now, in seconds, before the webhook is refused. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** A webhook event as the provider sent it. `created` is unix seconds. */
export interface ProviderEvent {
  id: string;
  type: string;
  created: number;
  data: Record<string, unknown>;
}

/**
 * Checks a webhook's `Provider-Signature` header, `t=<unix seconds>,v1=<hex>`: the signature is the HMAC-SHA256, in hex,
 * of `<t>.<body>`, keyed with the secret. Refused with `400` when no secret is set, when there is no header or it does not
 * parse, when no signature matches, or when its timestamp is more than `WEBHOOK_TOLERANCE_SECONDS` from `now`.
 */
export function verifyWebhookSignature(
  header: string | undefined,
  body: string,
  secret: string | undefined,
  now: Date = new Date(),
): void {
  if (secret === undefined) {
    throw new HttpError(400, 'webhooks are not accepted: the server has no webhook secret');
  }
  if (header === undefined) {
    throw new HttpError(400, 'the webhook has no Provider-Signature');
  }
  let timestamp: string | undefined;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const separator = part.indexOf('=');
    if (separator < 0) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name === 't') {
      timestamp = value;
    } else if (name === 'v1') {
      signatures.push(value);
    }
  }
  if (timestamp === undefined || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    throw new HttpError(400, 'the Provider-Signature does not parse');
  }

  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest();
  const matches = signatures.some(signature => {
    if (!/^[0-9a-f]+$/i.test(signature)) {
      return false;
    }
    const given = Buffer.from(signature, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!matches) {
    throw new HttpError(400, 'the webhook signature does not match');
  }

  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) {
    throw new HttpError(400, 'the webhook is more than five minutes old');
  }
}

/** A webhook body as the provider's API describes it. A body that is not an event is `400`. */
export function parseProviderEvent(body: string): ProviderEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new HttpError(400, 'the webhook body is not JSON');
  }
  const fields = requireObject(parsed);
  const id = requireString(fields, 'id');
  const type = requireString(fields, 'type');
  const { created, data } = fields;
  if (typeof created !== 'number' || !Number.isSafeInteger(created)) {
    throw new HttpError(400, 'created must be a whole number of seconds');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new HttpError(400, 'data must be an object');
  }
  return { id, type, created, data: data as Record<string, unknown> };
}

/**
 * When the provider says an event happened, as an ISO time: the event's `created`, which is when it happened at the provider,
 * not when OpenStay received it. A `created` no date holds is `400`, and the event is refused.
 */
export function eventTime(event: ProviderEvent): string {
  const at = new Date(event.created * 1000);
  if (Number.isNaN(at.getTime())) {
    throw new HttpError(400, 'created is not a time a date holds');
  }
  return at.toISOString();
}
