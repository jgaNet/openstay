import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { ILedger, LedgerEntry } from '@Contexts/Payments/Application/Ports/ILedger';
import { ILedgerQueries } from '@Contexts/Payments/Application/Ports/ILedgerQueries';
import { ILedgerMovements, LedgerMovement } from '@Contexts/Payments/Application/Ports/ILedgerMovements';
import {
  StatementLineReadModel,
  StatementLineType,
  StatementReadModel,
} from '@Contexts/Payments/Application/ReadModel/StatementReadModel';
import { StatementRange } from '@Contexts/Payments/Domain/Ledger/StatementRange';

type Row = {
  at: string;
  type: string;
  booking_id: string;
  amount: number;
};

const TABLE = `
  CREATE TABLE IF NOT EXISTS ledger_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    host_id TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL,
    event_id TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ledger_lines_by_host ON ledger_lines (host_id, at);
  -- A provider word writes each of its lines once: a second write of the same line is ignored (feature 35).
  CREATE UNIQUE INDEX IF NOT EXISTS ledger_lines_once ON ledger_lines (event_id, type);
`;

/**
 * The ledger: the movements of money of each host's bookings, in the application's database (feature 35, ADR 39). It is a read model
 * written by the provider's confirmed facts, in the transaction that applies each word. A line is kept with the day the provider said it
 * happened (`at`, an ISO time in UTC), so a statement's range compares days as text.
 */
export class SqliteLedger implements ILedger, ILedgerQueries, ILedgerMovements {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(TABLE);
  }

  async record(entries: LedgerEntry[]): Promise<void> {
    const insert = this.database.connection.prepare(
      'INSERT OR IGNORE INTO ledger_lines (host_id, booking_id, type, amount, at, event_id) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const entry of entries) {
      insert.run(entry.hostId, entry.bookingId, entry.type, entry.amount, entry.at, entry.eventId);
    }
  }

  async movementsOn(day: string): Promise<LedgerMovement[]> {
    const rows = this.database.connection
      .prepare('SELECT type, booking_id, amount FROM ledger_lines WHERE substr(at, 1, 10) = ? ORDER BY at, id')
      .all(day) as { type: string; booking_id: string; amount: number }[];
    return rows.map(row => ({ type: row.type as StatementLineType, reference: row.booking_id, amount: row.amount }));
  }

  async statementFor(hostId: string, range: StatementRange): Promise<StatementReadModel> {
    const { from, to } = range.details;
    const connection = this.database.connection;
    // A line's day is the first ten characters of its ISO time, so the range's days compare as text.
    const rows = connection
      .prepare(
        `SELECT at, type, booking_id, amount FROM ledger_lines
         WHERE host_id = ? AND substr(at, 1, 10) >= ? AND substr(at, 1, 10) < ?
         ORDER BY at, id`,
      )
      .all(hostId, from, to) as Row[];
    const balance = connection
      .prepare(
        'SELECT COALESCE(SUM(amount), 0) AS balance FROM ledger_lines WHERE host_id = ? AND substr(at, 1, 10) < ?',
      )
      .get(hostId, to) as { balance: number };

    return {
      lines: rows.map((row): StatementLineReadModel => ({
        at: row.at,
        type: row.type as StatementLineType,
        bookingId: row.booking_id,
        amount: row.amount,
      })),
      balance: balance.balance,
    };
  }
}
