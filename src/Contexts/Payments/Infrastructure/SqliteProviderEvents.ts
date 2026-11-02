import { IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * The provider's events applied, by id, in the application's database (ADR 31, ADR 32). A row is written in the transaction that applies
 * the event, so an event that was rolled back leaves no id, and one applied is never applied again.
 */
export class SqliteProviderEvents implements IProviderEvents {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS provider_events (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL
      );
    `);
  }

  async recorded(eventId: string): Promise<boolean> {
    return this.database.connection.prepare('SELECT 1 FROM provider_events WHERE id = ?').get(eventId) !== undefined;
  }

  async record(eventId: string, type: string): Promise<IResult<unknown>> {
    this.database.connection
      .prepare('INSERT OR IGNORE INTO provider_events (id, type) VALUES (?, ?)')
      .run(eventId, type);
    return Result.ok();
  }
}
