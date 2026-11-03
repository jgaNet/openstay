import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IStatementLedger, StatementEntry } from '@Contexts/Payments/Application/Ports/IStatementLedger';

/**
 * The host's ledger: one line per movement of money the provider confirmed (ADR 39). `fact` is unique, so a line the provider's
 * fact already made is ignored, whoever asks for it again. `at` is an ISO instant: it sorts as the time does.
 */
export const STATEMENT_LINES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS statement_lines (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    fact TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    at TEXT NOT NULL,
    type TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    amount INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS statement_lines_by_host ON statement_lines (host_id, at, seq);
`;

/** Writes the ledger in the database, on the connection of the transaction that confirmed the money (ADR 39, ADR 29). */
export class SqliteStatementLedger implements IStatementLedger {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(STATEMENT_LINES_SCHEMA);
  }

  async record(entries: StatementEntry[]): Promise<void> {
    const statement = this.database.connection.prepare(
      `INSERT OR IGNORE INTO statement_lines (fact, host_id, at, type, booking_id, amount)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const entry of entries) {
      statement.run(entry.fact, entry.hostId, entry.at, entry.type, entry.bookingId, entry.amount);
    }
  }
}
