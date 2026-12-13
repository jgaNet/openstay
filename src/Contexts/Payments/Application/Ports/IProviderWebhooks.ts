import { ProviderEvent } from '@Contexts/Payments/Application/Commands/ApplyProviderEvent/ApplyProviderEventEventCommandEvent';

/**
 * What a webhook says, once read (docs/brief.md §4.7, ADR 31):
 * - `refused`: the signature is missing, does not match or is too old; nothing is applied.
 * - `unreadable`: signed, but not an event of the provider.
 * - `unavailable`: an event, but what it is about could not be learned from the provider now; it is sent again.
 * - `events`: the events in Port Ouvert's words (`payment.succeeded`, `refund.failed`, `payout.paid`, `account.updated`…), none
 *   when the provider spoke of nothing Port Ouvert follows.
 */
export type WebhookReading =
  | { outcome: 'refused' }
  | { outcome: 'unreadable' }
  | { outcome: 'unavailable'; reason: string }
  | { outcome: 'events'; events: ProviderEvent[] };

/**
 * The provider's webhooks, read into Port Ouvert's words: whether one came from the provider, and what it says happened. The
 * provider's own vocabulary stays behind it, so the commands that apply an event know one language whatever the provider.
 */
export interface IProviderWebhooks {
  read(rawBody: string, headers: Record<string, string | string[] | undefined>, now: Date): Promise<WebhookReading>;
}
