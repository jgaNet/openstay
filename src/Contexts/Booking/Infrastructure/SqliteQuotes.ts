import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { Quote, QuoteSnapshot } from '@Contexts/Booking/Domain/Quote/Quote';
import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** One row a quote. Its lines are kept as they were given, so a later change of the listing cannot reach them. */
export const QUOTES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS quotes (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    lines_json TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;

export type QuoteRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  cancellation_policy: string;
  lines_json: string;
  valid_until: string;
  version: number;
};

/**
 * The quotes in the database. A quote is written once, when it is given: its version is 0 until then, and it is
 * stored at 1. A quote is never changed, so a second save of one is refused as a conflict rather than applied.
 */
export class SqliteQuotes implements IQuoteRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(QUOTES_SCHEMA);
  }

  async findById(id: string): Promise<Quote | null> {
    const row = this.database.connection.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as QuoteRow | undefined;
    return row ? Quote.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(quote: Quote): Promise<IResult<undefined>> {
    const s = quote.toSnapshot();
    if (quote.version !== 0) {
      return Result.fail(
        new ConcurrencyConflictException('Booking', 'A quote is never changed once given', { id: s.id }),
      );
    }

    this.database.connection
      .prepare(
        'INSERT INTO quotes (id, listing_id, traveller_id, check_in, check_out, guests, cancellation_policy, lines_json, valid_until, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        s.id,
        s.listingId,
        s.travellerId,
        s.checkIn,
        s.checkOut,
        s.guests,
        s.cancellationPolicy,
        JSON.stringify(s.lines),
        s.validUntil,
        1,
      );
    return Result.ok();
  }
}

function toSnapshot(row: QuoteRow): QuoteSnapshot {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    cancellationPolicy: row.cancellation_policy,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    validUntil: row.valid_until,
    version: row.version,
  };
}
