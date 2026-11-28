import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/** The provider's events applied so far, by id. Written in the transaction that applies each one (ADR 29). */
export const PROVIDER_EVENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS provider_events (
    id TEXT PRIMARY KEY
  );
`;

export class PostgresProviderEvents implements IProviderEvents {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PROVIDER_EVENTS_SCHEMA);
  }

  async has(eventId: string): Promise<boolean> {
    return (await this.database.get('SELECT 1 FROM provider_events WHERE id = ?', eventId)) !== undefined;
  }

  async record(eventId: string): Promise<void> {
    await this.database.run('INSERT INTO provider_events (id) VALUES (?)', eventId);
  }
}
