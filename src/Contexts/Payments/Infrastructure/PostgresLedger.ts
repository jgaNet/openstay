import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { ILedger, LedgerEntry, TouristTaxLine } from '@Contexts/Payments/Application/Ports/ILedger';
import { ILedgerQueries } from '@Contexts/Payments/Application/Ports/ILedgerQueries';
import { ILedgerMovements, LedgerMovement } from '@Contexts/Payments/Application/Ports/ILedgerMovements';
import { ITouristTaxQueries } from '@Contexts/Payments/Application/Ports/ITouristTaxQueries';
import { IEarningsQueries } from '@Contexts/Payments/Application/Ports/IEarningsQueries';
import { CityTaxReadModel } from '@Contexts/Payments/Application/ReadModel/TouristTaxReadModel';
import { MonthEarningsReadModel } from '@Contexts/Payments/Application/ReadModel/EarningsReadModel';
import { EarningsYear } from '@Contexts/Payments/Domain/Ledger/EarningsYear';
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

/**
 * The ledger: the movements of money of each host's bookings, in the application's database (feature 35, ADR 39). It is a read model
 * written by the provider's confirmed facts, in the transaction that applies each word. A line is kept with the day the provider said it
 * happened (`at`, an ISO time in UTC), so a statement's range compares days as text.
 */
export class PostgresLedger implements ILedger, ILedgerQueries, ILedgerMovements, ITouristTaxQueries, IEarningsQueries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS payments',
      `CREATE TABLE IF NOT EXISTS payments.ledger_lines (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        host_id TEXT NOT NULL,
        booking_id TEXT NOT NULL,
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        at TEXT NOT NULL,
        event_id TEXT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS ledger_lines_by_host ON payments.ledger_lines (host_id, at)',
      // A provider word writes each of its lines once: a second write of the same line is ignored (feature 35). A payout of several
      // bookings writes one line per booking under one word, so the booking is part of the key (feature 47).
      'DROP INDEX IF EXISTS payments.ledger_lines_once',
      'CREATE UNIQUE INDEX IF NOT EXISTS ledger_lines_once_per_booking ON payments.ledger_lines (event_id, type, booking_id)',
      // The tourist tax a paid stay collected for its city, once per booking. It is the city's money, not the host's, so it is kept apart
      // from the statement's lines (feature 38).
      `CREATE TABLE IF NOT EXISTS payments.tourist_tax_lines (
        booking_id TEXT PRIMARY KEY,
        host_id TEXT NOT NULL,
        city TEXT NOT NULL,
        check_in TEXT NOT NULL,
        amount INTEGER NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS tourist_tax_lines_by_host ON payments.tourist_tax_lines (host_id, check_in)',
    );
  }

  async record(entries: LedgerEntry[]): Promise<void> {
    for (const entry of entries) {
      await this.database.query(
        'INSERT INTO payments.ledger_lines (host_id, booking_id, type, amount, at, event_id) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING',
        [entry.hostId, entry.bookingId, entry.type, entry.amount, entry.at, entry.eventId],
      );
    }
  }

  async recordTouristTax(lines: TouristTaxLine[]): Promise<void> {
    for (const line of lines) {
      await this.database.query(
        'INSERT INTO payments.tourist_tax_lines (booking_id, host_id, city, check_in, amount) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
        [line.bookingId, line.hostId, line.city, line.checkIn, line.amount],
      );
    }
  }

  async collectedFor(hostId: string, month: TaxMonth): Promise<CityTaxReadModel[]> {
    // A refund is money back to the traveller, so its line is negative. The tax is refunded first, since it is refundable in full (ADR 9):
    // what a stay still holds of its tax is the tax less what was refunded, and never less than nothing.
    const { rows } = await this.database.query<{ city: string; tax: number; refunded: number }>(
      `SELECT t.city AS city, t.amount AS tax,
         COALESCE((SELECT SUM(r.amount) FROM payments.ledger_lines r
           WHERE r.host_id = t.host_id AND r.booking_id = t.booking_id AND r.type = 'refund'), 0) AS refunded
       FROM payments.tourist_tax_lines t
       WHERE t.host_id = $1 AND substr(t.check_in, 1, 7) = $2`,
      [hostId, month.details.month],
    );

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
    const { rows } = await this.database.query<{ type: string; booking_id: string; amount: number }>(
      'SELECT type, booking_id, amount FROM payments.ledger_lines WHERE substr(at, 1, 10) = $1 ORDER BY at COLLATE "C", id',
      [day],
    );
    return rows.map(row => ({ type: row.type as StatementLineType, reference: row.booking_id, amount: row.amount }));
  }

  async statementFor(hostId: string, range: StatementRange): Promise<StatementReadModel> {
    const { from, to } = range.details;
    // A line's day is the first ten characters of its ISO time, so the range's days compare as text.
    const { rows } = await this.database.query<Row>(
      `SELECT at, type, booking_id, amount FROM payments.ledger_lines
       WHERE host_id = $1 AND substr(at, 1, 10) >= $2 AND substr(at, 1, 10) < $3
       ORDER BY at COLLATE "C", id`,
      [hostId, from, to],
    );
    const balance = (
      await this.database.query<{ balance: number }>(
        'SELECT COALESCE(SUM(amount), 0) AS balance FROM payments.ledger_lines WHERE host_id = $1 AND substr(at, 1, 10) < $2',
        [hostId, to],
      )
    ).rows[0];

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

  async earningsFor(hostId: string, year: EarningsYear): Promise<MonthEarningsReadModel[]> {
    // A line's month is the first seven characters of its ISO time (UTC) and its year the first four. A fee, a refund and a payout are
    // negative on the ledger, so they are flipped to the positive amounts the host reads.
    const { rows } = await this.database.query<{
      month: string;
      charged: number;
      fees: number;
      refunded: number;
      paid_out: number;
    }>(
      `SELECT substr(at, 1, 7) AS month,
         COALESCE(SUM(amount) FILTER (WHERE type = 'charge'), 0) AS charged,
         COALESCE(-SUM(amount) FILTER (WHERE type = 'fee'), 0) AS fees,
         COALESCE(-SUM(amount) FILTER (WHERE type = 'refund'), 0) AS refunded,
         COALESCE(-SUM(amount) FILTER (WHERE type = 'payout'), 0) AS paid_out
       FROM payments.ledger_lines
       WHERE host_id = $1 AND substr(at, 1, 4) = $2 AND type IN ('charge', 'fee', 'refund', 'payout')
       GROUP BY substr(at, 1, 7)
       ORDER BY substr(at, 1, 7) COLLATE "C"`,
      [hostId, year.details.year],
    );

    return rows.map((row): MonthEarningsReadModel => ({
      month: row.month,
      charged: row.charged,
      fees: row.fees,
      refunded: row.refunded,
      paidOut: row.paid_out,
    }));
  }
}
