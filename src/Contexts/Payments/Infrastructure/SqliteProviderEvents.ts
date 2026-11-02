import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/** The provider's events applied so far, by id. Written in the transaction that applies each one (ADR 29). */
export const PROVIDER_EVENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS provider_events (
    id TEXT PRIMARY KEY
  );
`;

export class SqliteProviderEvents implements IProviderEvents {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(PROVIDER_EVENTS_SCHEMA);
  }

  async has(eventId: string): Promise<boolean> {
    return this.database.connection.prepare('SELECT 1 FROM provider_events WHERE id = ?').get(eventId) !== undefined;
  }

  async record(eventId: string): Promise<void> {
    this.database.connection.prepare('INSERT INTO provider_events (id) VALUES (?)').run(eventId);
  }
}
