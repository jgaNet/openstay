import { createHmac, timingSafeEqual } from 'node:crypto';

/** A webhook whose timestamp is more than this many seconds old is refused. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Whether `header` (`t=<unix seconds>,v1=<signature>`, where a `v1` may repeat) is the signature of `body` under `secret`,
 * made within the tolerance before `nowMs`. The signature is the HMAC-SHA256, in hex, of `<t>.<body>`. Without a secret,
 * or without a header, nothing is valid.
 */
export function verifyWebhookSignature(
  header: string | undefined,
  body: string,
  secret: string | undefined,
  nowMs: number,
): boolean {
  if (header === undefined || secret === undefined || secret === '') {
    return false;
  }
  const parts = header.split(',').map(part => part.trim());
  const timestamp = parts.find(part => part.startsWith('t='))?.slice(2);
  const signatures = parts.filter(part => part.startsWith('v1=')).map(part => part.slice(3));
  if (timestamp === undefined || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    return false;
  }
  if (nowMs / 1000 - Number(timestamp) > WEBHOOK_TOLERANCE_SECONDS) {
    return false;
  }
  const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest();
  return signatures.some(
    signature =>
      /^[0-9a-f]+$/i.test(signature) &&
      signature.length === expected.length * 2 &&
      timingSafeEqual(Buffer.from(signature, 'hex'), expected),
  );
}
