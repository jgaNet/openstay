/**
 * Whether a webhook came from the provider: its signature over the body as it was sent, and its timestamp not older than five
 * minutes. Without a secret nothing is signed, so nothing is accepted.
 */
export interface IWebhookSignatures {
  verify(rawBody: string, header: string | undefined, now: Date): boolean;
}
