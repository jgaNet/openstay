import { createHmac, timingSafeEqual } from 'node:crypto';

import { IWebhookSignatures } from '@Contexts/Payments/Application/Ports/IWebhookSignatures';

/**
 * A webhook older than this, or dated further than this in the future, is refused, whatever its signature
 * (`Provider-Signature`'s `t`, in seconds): a signed body is replayable only inside this window around now.
 */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * The provider's signature: `Provider-Signature: t=<unix seconds>,v1=<hex>`, where `v1` is the HMAC-SHA256 of `<t>.<body as sent>`
 * keyed with the webhook secret. Without a secret nothing can be checked, so nothing is accepted.
 */
export class HmacWebhookSignatures implements IWebhookSignatures {
  constructor(private readonly secret: string | undefined) {}

  verify(rawBody: string, header: string | undefined, now: Date): boolean {
    if (!this.secret || !header) return false;

    const fields = new Map<string, string>();
    for (const part of header.split(',')) {
      const at = part.indexOf('=');
      if (at > 0) fields.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
    }
    const timestamp = Number(fields.get('t'));
    const signature = fields.get('v1');
    if (!Number.isInteger(timestamp) || !signature) return false;
    if (Math.abs(now.getTime() / 1000 - timestamp) > WEBHOOK_TOLERANCE_SECONDS) return false;

    const expected = createHmac('sha256', this.secret).update(`${timestamp}.${rawBody}`).digest('hex');
    const given = Buffer.from(signature);
    const wanted = Buffer.from(expected);
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  }
}
