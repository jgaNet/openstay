import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { QuoteRow, quotesTable, toSnapshot } from '@Contexts/Booking/Infrastructure/SqliteQuoteStore';

/**
 * The quotes in SQLite (ADR 2). A quote is written once and never changed: a save joins the unit of
 * work's transaction, and an INSERT the primary key refuses is the conflict a second save would be.
 */
export class SqliteQuoteRepository implements IQuoteRepository {
  constructor(private readonly source: SqliteDataSource) {
    quotesTable(source);
  }

  async findById(id: string): Promise<Quote | null> {
    const row = this.source.database.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as QuoteRow | undefined;
    return row ? Quote.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(quote: Quote): Promise<IResult<void>> {
    const s = quote.toSnapshot();
    const stored = this.source.database.prepare('SELECT version FROM quotes WHERE id = ?').get(s.id);
    if (stored || s.version !== 0) {
      return Result.fail(new ConcurrencyConflictException('Booking', 'A quote is never changed', { id: s.id }));
    }
    SqliteUnitOfWork.write(this.source, database => {
      const changes = database
        .prepare(
          `INSERT OR IGNORE INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines,
             total, cancellation_policy, quoted_at, valid_until, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          s.id,
          s.travellerId,
          s.listingId,
          s.checkIn,
          s.checkOut,
          s.guests,
          quote.stay.nights.length,
          JSON.stringify(s.lines),
          quote.total,
          s.cancellationPolicy,
          s.quotedAt,
          s.validUntil,
          s.version + 1,
        ).changes;
      if (changes !== 1) throw new Error(`Quote ${s.id} was already stored`);
    });
    return Result.ok();
  }
}
