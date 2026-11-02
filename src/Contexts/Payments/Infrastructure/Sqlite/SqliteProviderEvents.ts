import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * Applied provider events in the application's database. `INSERT OR IGNORE` on the event's id answers whether the row was
 * new; it runs on the writer, inside the command's transaction, so it commits or rolls back with the change it records.
 */
export class SqliteProviderEvents implements IProviderEvents {
  constructor(private readonly db: SqliteDatabase) {}

  async recordOnce(eventId: string, type: string): Promise<boolean> {
    const { changes } = this.db.writer
      .prepare('INSERT OR IGNORE INTO provider_events (id, type) VALUES (?, ?)')
      .run(eventId, type);
    return Number(changes) > 0;
  }
}
