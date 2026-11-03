import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { ILedger, LedgerEntry, TouristTaxLine } from '@Contexts/Payments/Application/Ports/ILedger';
import { ILedgerQueries } from '@Contexts/Payments/Application/Ports/ILedgerQueries';
import { ILedgerMovements, LedgerMovement } from '@Contexts/Payments/Application/Ports/ILedgerMovements';
import { ITouristTaxQueries } from '@Contexts/Payments/Application/Ports/ITouristTaxQueries';
import { CityTaxReadModel } from '@Contexts/Payments/Application/ReadModel/TouristTaxReadModel';
import { TaxMonth } from '@Contexts/Payments/Domain/Ledger/TaxMonth';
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
  -- The tourist tax a paid stay collected for its city, once per booking. It is the city's money, not the host's, so it is kept apart
  -- from the statement's lines (feature 38).
  CREATE TABLE IF NOT EXISTS tourist_tax_lines (
    booking_id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    city TEXT NOT NULL,
    check_in TEXT NOT NULL,
    amount INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tourist_tax_lines_by_host ON tourist_tax_lines (host_id, check_in);
`;

/**
 * The ledger: the movements of money of each host's bookings, in the application's database (feature 35, ADR 39). It is a read model
 * written by the provider's confirmed facts, in the transaction that applies each word. A line is kept with the day the provider said it
 * happened (`at`, an ISO time in UTC), so a statement's range compares days as text.
 */
export class SqliteLedger implements ILedger, ILedgerQueries, ILedgerMovements, ITouristTaxQueries {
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

  async recordTouristTax(lines: TouristTaxLine[]): Promise<void> {
    const insert = this.database.connection.prepare(
      'INSERT OR IGNORE INTO tourist_tax_lines (booking_id, host_id, city, check_in, amount) VALUES (?, ?, ?, ?, ?)',
    );
    for (const line of lines) {
      insert.run(line.bookingId, line.hostId, line.city, line.checkIn, line.amount);
    }
  }

  async collectedFor(hostId: string, month: TaxMonth): Promise<CityTaxReadModel[]> {
    // A refund is money back to the traveller, so its line is negative. The tax is refunded first, since it is refundable in full (ADR 9):
    // what a stay still holds of its tax is the tax less what was refunded, and never less than nothing.
    const rows = this.database.connection
      .prepare(
        `SELECT t.city AS city, t.amount AS tax,
           COALESCE((SELECT SUM(r.amount) FROM ledger_lines r
             WHERE r.host_id = t.host_id AND r.booking_id = t.booking_id AND r.type = 'refund'), 0) AS refunded
         FROM tourist_tax_lines t
         WHERE t.host_id = ? AND substr(t.check_in, 1, 7) = ?`,
      )
      .all(hostId, month.details.month) as { city: string; tax: number; refunded: number }[];

    const byCity = new Map<string, number>();
    for (const row of rows) {
      byCity.set(row.city, (byCity.get(row.city) ?? 0) + Math.max(0, row.tax + row.refunded));
    }
    return [...byCity.entries()]
      .filter(([, collected]) => collected > 0)
      .sort(([a], [b]) => a.localeCompare(b, 'en'))
      .map(([city, collected]) => ({ city, collected }));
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
