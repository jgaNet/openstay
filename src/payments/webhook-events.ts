import { clockIso } from '../clock';
import type { Database } from '../database';
import { inTransaction } from '../transactions';
import type { ProviderEvent } from './webhook';

/**
 * The provider's webhook events, each applied once. `receive` makes the event's change and records its id in one transaction:
 * the change and the record are kept together, or neither is. So an event delivered again, whether the provider repeats it or
 * OpenStay stopped after applying it and before answering, finds its id recorded and changes nothing. An event whose change
 * fails is not recorded, so the provider's next delivery applies it.
 */
export class WebhookEvents {
  constructor(private readonly database: Database) {}

  /** Applies the event with `apply`, unless its id was applied before. Answers whether `apply` ran now. */
  async receive(event: ProviderEvent, apply: () => Promise<void> | void): Promise<boolean> {
    return inTransaction(this.database, async () => {
      const seen =
        (await this.database.prepare('SELECT 1 FROM webhook_events WHERE id = ?').get(event.id)) !== undefined;
      if (seen) {
        return false;
      }
      await apply();
      await this.database
        .prepare('INSERT INTO webhook_events (id, type, received_at) VALUES (?, ?, ?)')
        .run(event.id, event.type, clockIso());
      return true;
    });
  }
}
