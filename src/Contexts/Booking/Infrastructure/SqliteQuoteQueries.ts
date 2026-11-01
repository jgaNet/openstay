import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { IQuoteQueries, QuoteView } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { QuoteRow, quotesTable } from '@Contexts/Booking/Infrastructure/SqliteQuoteStore';

/** The quotes as screens read them, from the table the repository writes. */
export class SqliteQuoteQueries implements IQuoteQueries {
  constructor(private readonly source: SqliteDataSource) {
    quotesTable(source);
  }

  async findQuote(id: string): Promise<QuoteView | null> {
    const row = this.source.database.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as QuoteRow | undefined;
    if (!row) return null;
    return {
      id: row.id,
      travellerId: row.traveller_id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      nights: row.nights,
      lines: JSON.parse(row.lines),
      total: row.total,
      cancellationPolicy: row.cancellation_policy,
      validUntil: row.valid_until,
    };
  }
}
