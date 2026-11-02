import { createHmac, timingSafeEqual } from 'node:crypto';
import { Refusal } from '../errors';

/** The longest a webhook may be old when it arrives, in seconds. Older ones are refused. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** A webhook the provider sent: its own id, what happened, when it was created (unix seconds), and what it is about. */
export interface ProviderEvent {
  id: string;
  type: string;
  created: number;
  data: object;
}

/**
 * Checks the `Provider-Signature` header (`t=<unix seconds>,v1=<signature>`) against the body as it was sent. The signature
 * is the HMAC-SHA256, in hex, of `<t>.<body>`, keyed with the webhook secret. Refuses (400) a missing or malformed header, no
 * secret to check it with, a signature that does not match, and a timestamp more than five minutes before `now`.
 */
export function checkSignature(body: string, header: string | undefined, secret: string | undefined, now: Date): void {
  const parts = (header ?? '').split(',').map(part => {
    const at = part.indexOf('=');
    return at < 0 ? ['', ''] : [part.slice(0, at).trim(), part.slice(at + 1).trim()];
  });
  const timestamp = parts.find(([name]) => name === 't')?.[1];
  const signatures = parts.filter(([name]) => name === 'v1').map(([, value]) => value);
  if (timestamp === undefined || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    throw new Refusal(400, 'the webhook carries no signature');
  }
  if (secret === undefined) {
    throw new Refusal(400, 'the webhook signature does not match');
  }
  if (Math.floor(now.getTime() / 1000) - Number(timestamp) > WEBHOOK_TOLERANCE_SECONDS) {
    throw new Refusal(400, 'the webhook is more than five minutes old');
  }
  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  const matches = signatures.some(signature => sameHex(expected, signature));
  if (!matches) {
    throw new Refusal(400, 'the webhook signature does not match');
  }
}

/** Compares two hex strings in time that does not depend on where they differ. False when either is not hex of the same length. */
function sameHex(expected: string, given: string): boolean {
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(given, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reads the body of a webhook as an event. Refuses (400) a body that is not JSON or does not have the event's fields. */
export function eventOf(body: string): ProviderEvent {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw new Refusal(400, 'the webhook is not JSON');
  }
  const event = value as Partial<Record<keyof ProviderEvent, unknown>> | null;
  if (
    typeof event !== 'object' ||
    event === null ||
    typeof event.id !== 'string' ||
    typeof event.type !== 'string' ||
    !Number.isInteger(event.created) ||
    typeof event.data !== 'object' ||
    event.data === null
  ) {
    throw new Refusal(400, 'the webhook is not a provider event');
  }
  return event as ProviderEvent;
}
