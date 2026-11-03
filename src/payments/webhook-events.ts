import type { Database } from '../database';

/**
 * Keeps the webhook events the provider sent that were handled, by their ids, so that a delivery again of one of them
 * changes nothing.
 */
export class WebhookEventStore {
  constructor(private readonly db: Database) {}

  /**
   * Runs `work` in one write transaction. Recording an event and making its change are both in it, so an event is
   * recorded if and only if its change was kept: a crash while handling one leaves it unrecorded, and the provider's
   * next delivery of it makes the change.
   */
  transaction<T>(work: () => Promise<T>): Promise<T> {
    return this.db.transaction(work);
  }

  /**
   * Records the event `id`, of `type`, as handled. Answers `true` when it was not recorded yet, and `false` when it was,
   * so that its change is not made twice.
   */
  async keep(id: string, type: string): Promise<boolean> {
    const changed = await this.db.run(
      'INSERT INTO webhook_events (id, type, received_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [id, type, new Date().toISOString()],
    );
    return changed === 1;
  }
}
