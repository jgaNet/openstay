import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';
import { IProviderWebhooks, WebhookReading } from '@Contexts/Payments/Application/Ports/IProviderWebhooks';
import { IWebhookSignatures } from '@Contexts/Payments/Application/Ports/IWebhookSignatures';

/**
 * The webhooks of the provider Port Ouvert speaks to over HTTP (`PAYMENT_PROVIDER_URL`, docs/adr/0031): signed in
 * `Provider-Signature`, and already worded as Port Ouvert words them, so a body that is an event is that one event.
 */
export class SignedProviderWebhooks implements IProviderWebhooks {
  constructor(private readonly signatures: IWebhookSignatures) {}

  async read(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    now: Date,
  ): Promise<WebhookReading> {
    const signature = headers['provider-signature'];
    if (!this.signatures.verify(rawBody, typeof signature === 'string' ? signature : undefined, now)) {
      return { outcome: 'refused' };
    }
    const event = parseProviderEvent(rawBody);
    return event ? { outcome: 'events', events: [event] } : { outcome: 'unreadable' };
  }
}

/** The body as the provider words an event: an id, a type and the object it is about. Anything else is not an event. */
function parseProviderEvent(rawBody: string): ProviderEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;

  const { id, type, created, data } = body as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || typeof type !== 'string') return null;
  if (typeof data !== 'object' || data === null) return null;
  return { id, type, created: Number(created), data: data as Record<string, unknown> };
}
