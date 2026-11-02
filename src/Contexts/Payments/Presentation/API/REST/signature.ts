import { createHmac, timingSafeEqual } from 'node:crypto';

/** How old a webhook may be, in seconds, before it is refused. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Whether a `Provider-Signature: t=<unix seconds>,v1=<hex>` header proves that the provider sent this body: the
 * HMAC-SHA256 of `<t>.<body as sent>` under the secret, made no more than five minutes ago.
 */
export function isSignedByProvider({
  header,
  body,
  secret,
  nowSeconds = Math.floor(Date.now() / 1000),
}: {
  header: string | undefined;
  body: string;
  secret: string | undefined;
  nowSeconds?: number;
}): boolean {
  if (!secret || !header) return false;

  const parts = header.split(',').map(part => part.trim().split('=') as [string, string]);
  const t = parts.find(([key]) => key === 't')?.[1];
  const timestamp = Number(t);
  if (!t || !Number.isFinite(timestamp)) return false;
  if (Math.abs(nowSeconds - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return false;

  const expected = createHmac('sha256', secret).update(`${t}.${body}`).digest();
  return parts
    .filter(([key]) => key === 'v1')
    .some(([, value]) => {
      const given = Buffer.from(value ?? '', 'hex');
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
}
