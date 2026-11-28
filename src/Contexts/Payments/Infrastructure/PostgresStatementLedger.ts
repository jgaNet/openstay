import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IStatementLedger, StatementEntry } from '@Contexts/Payments/Application/Ports/IStatementLedger';

/**
 * The host's ledger: one line per movement of money the provider confirmed (ADR 39). `fact` is unique, so a line the provider's
 * fact already made is ignored, whoever asks for it again. `at` is an ISO instant: it sorts as the time does.
 */
export const STATEMENT_LINES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS statement_lines (
    seq SERIAL PRIMARY KEY,
    fact TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    at TEXT NOT NULL,
    type TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    reference TEXT,
    amount INTEGER NOT NULL
  );
  ALTER TABLE statement_lines ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  CREATE INDEX IF NOT EXISTS statement_lines_by_host ON statement_lines (host_id, at, seq);
  CREATE INDEX IF NOT EXISTS statement_lines_by_host_currency ON statement_lines (host_id, currency, at, seq);
`;

/** Writes the ledger in the database, in the transaction that confirmed the money (ADR 39, ADR 29). */
export class PostgresStatementLedger implements IStatementLedger {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', STATEMENT_LINES_SCHEMA);
  }

  async record(entries: StatementEntry[]): Promise<void> {
    for (const entry of entries) {
      await this.database.run(
        `INSERT INTO statement_lines (fact, host_id, at, type, booking_id, reference, amount, currency)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        entry.fact,
        entry.hostId,
        entry.at,
        entry.type,
        entry.bookingId,
        entry.reference ?? null,
        entry.amount,
        entry.currency,
      );
    }
  }
}
