import { IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { IQuotes } from '@Contexts/Booking/Application/Ports/IQuotes';
import { QuoteReadModel } from '@Contexts/Booking/Application/ReadModel/QuoteReadModel';
import { Quote, QuoteLine, QuoteSnapshot } from '@Contexts/Booking/Domain/Quote/Quote';

type QuoteRow = {
  id: string;
  traveller_id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  lines: string;
  total: number;
  cancellation_policy: string;
  created_at: string;
  valid_until: string;
};

/**
 * The quotes in the application's database: one row per quote, written once. Its lines are kept as they were given, so a
 * quote reads back exactly as it was frozen (ADR 6), and a booking loads it to book from it (ADR 7).
 */
export class SqliteQuotes implements IQuotes, IQuoteQueries {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS quotes (
        id TEXT PRIMARY KEY,
        traveller_id TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        check_in TEXT NOT NULL,
        check_out TEXT NOT NULL,
        guests INTEGER NOT NULL,
        nights INTEGER NOT NULL,
        lines TEXT NOT NULL,
        total INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        created_at TEXT NOT NULL,
        valid_until TEXT NOT NULL
      );
    `);
  }

  async save(quote: Quote): Promise<IResult<unknown>> {
    const s = quote.toSnapshot();
    this.database.connection
      .prepare(
        `INSERT INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
           cancellation_policy, created_at, valid_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        s.id,
        s.travellerId,
        s.listingId,
        s.checkIn,
        s.checkOut,
        s.guests,
        s.nights,
        JSON.stringify(s.lines),
        s.total,
        s.cancellationPolicy,
        s.createdAt,
        s.validUntil,
      );
    return Result.ok();
  }

  async load(id: string): Promise<Quote | null> {
    const row = this.row(id);
    if (!row) return null;
    return Quote.fromSnapshot(toSnapshot(row));
  }

  async findById(id: string): Promise<QuoteReadModel | null> {
    const row = this.row(id);
    if (!row) return null;
    return {
      id: row.id,
      travellerId: row.traveller_id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      nights: row.nights,
      lines: JSON.parse(row.lines) as QuoteLine[],
      total: row.total,
      cancellationPolicy: row.cancellation_policy,
      validUntil: row.valid_until,
    };
  }

  private row(id: string): QuoteRow | null {
    const row = this.database.connection
      .prepare(
        `SELECT id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
           cancellation_policy, created_at, valid_until
         FROM quotes WHERE id = ?`,
      )
      .get(id) as QuoteRow | undefined;
    return row ?? null;
  }
}

function toSnapshot(row: QuoteRow): QuoteSnapshot {
  return {
    id: row.id,
    travellerId: row.traveller_id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: row.nights,
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    createdAt: row.created_at,
    validUntil: row.valid_until,
  };
}
