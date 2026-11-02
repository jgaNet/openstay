import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * Applied provider events in the application's database. `ON CONFLICT DO NOTHING` on the event's id answers whether the row was
 * new; it runs on the writer, inside the command's transaction, so it commits or rolls back with the change it records.
 */
export class PostgresProviderEvents implements IProviderEvents {
  constructor(private readonly db: PostgresDatabase) {}

  async recordOnce(eventId: string, type: string): Promise<boolean> {
    const { changes } = await this.db.writer.run(
      'INSERT INTO provider_events (id, type) VALUES (?, ?) ON CONFLICT DO NOTHING',
      eventId,
      type,
    );
    return Number(changes) > 0;
  }
}
