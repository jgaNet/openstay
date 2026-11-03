import { Database, inWriteTransaction } from '../database';
import type { ProviderEvent } from './webhooks';

/** Something that changes what OpenStay keeps when a webhook event arrives. */
export interface EventApplier {
  apply(event: ProviderEvent): Promise<void>;
}

/**
 * The provider's webhook events, each applied once. The provider sends an event again when it got no answer, and may
 * send it again after OpenStay crashed while handling it: a repeat of an event already applied, by its `id`, is answered
 * and changes nothing. The event is recorded in the same transaction that applies it, so a crash while it is handled
 * rolls both back, and the provider's next delivery applies it afresh.
 */
export class WebhookEvents {
  /** `appliers` are the parts of the application that act on events, each in turn. */
  constructor(
    private readonly database: Database,
    private readonly appliers: readonly EventApplier[],
  ) {}

  /** Applies `event` unless an event with its id was applied before. Any failure rolls the whole of it back. */
  receive(event: ProviderEvent): Promise<void> {
    return inWriteTransaction(this.database, async () => {
      const seen = await this.database.get('SELECT 1 FROM webhook_events WHERE id = ?', [event.id]);
      if (seen !== undefined) {
        return;
      }
      for (const applier of this.appliers) {
        await applier.apply(event);
      }
      await this.database.run('INSERT INTO webhook_events (id, type, created, received_at) VALUES (?, ?, ?, ?)', [
        event.id,
        event.type,
        event.created,
        new Date().toISOString(),
      ]);
    });
  }
}
