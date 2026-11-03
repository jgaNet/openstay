import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IProviderEvents } from '@Contexts/Payments/Application/Ports/IProviderEvents';

/**
 * The provider's events applied, by id, in the application's database (ADR 31, ADR 32). A row is written in the transaction that applies
 * the event, so an event that was rolled back leaves no id, and one applied is never applied again.
 */
export class PostgresProviderEvents implements IProviderEvents {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS payments',
      'CREATE TABLE IF NOT EXISTS payments.provider_events (id TEXT PRIMARY KEY, type TEXT NOT NULL)',
    );
  }

  async recorded(eventId: string): Promise<boolean> {
    const { rows } = await this.database.query('SELECT 1 FROM payments.provider_events WHERE id = $1', [eventId]);
    return rows.length > 0;
  }

  async record(eventId: string, type: string): Promise<IResult<unknown>> {
    await this.database.query(
      'INSERT INTO payments.provider_events (id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [eventId, type],
    );
    return Result.ok();
  }
}
