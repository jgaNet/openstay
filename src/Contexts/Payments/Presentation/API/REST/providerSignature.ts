import { createHmac, timingSafeEqual } from 'node:crypto';

/** How old a webhook may be, in seconds, before it is refused. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Whether a webhook is the provider's: its `Provider-Signature` header is `t=<unix seconds>,v1=<signature>`, the signature
 * the HMAC-SHA256, in hex, of `<t>.<the body as sent>` keyed with PAYMENT_WEBHOOK_SECRET (read now, not at start). A
 * webhook with no header, no secret to check against, another signature or more than five minutes old is not.
 */
export function isFromProvider(rawBody: string, header: string | undefined, now: Date = new Date()): boolean {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret || !header) return false;

  const parts = new Map<string, string[]>();
  for (const part of header.split(',')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const key = part.slice(0, at).trim();
    parts.set(key, [...(parts.get(key) ?? []), part.slice(at + 1).trim()]);
  }
  const t = parts.get('t')?.[0];
  const signatures = parts.get('v1') ?? [];
  if (t === undefined || !/^\d+$/.test(t) || signatures.length === 0) return false;
  if (Math.abs(now.getTime() / 1000 - Number(t)) > WEBHOOK_TOLERANCE_SECONDS) return false;

  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  return signatures.some(signature => {
    const given = Buffer.from(signature, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
