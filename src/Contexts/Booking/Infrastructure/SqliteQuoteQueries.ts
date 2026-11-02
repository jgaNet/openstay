import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { DAY_MS, parseDay } from '@Contexts/Booking/Domain/Night';
import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { HouseRules, QuoteLine, QuoteView, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { QuoteRow } from './SqliteQuotes';

/** The quotes' read models, read from the table the quotes are written to. Created by SqliteQuotes. */
export class SqliteQuoteQueries implements IQuoteQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findView(id: string): Promise<QuoteView | null> {
    const row = this.database.connection.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as QuoteRow | undefined;
    return row ? toView(row) : null;
  }

  /**
   * The traveller's quotes, the most recently given first. A quote is inserted once, when it is given, so the row order
   * is the order it was given in.
   */
  async findByTraveller(travellerId: string): Promise<QuoteView[]> {
    const rows = this.database.connection
      .prepare('SELECT * FROM quotes WHERE traveller_id = ? ORDER BY rowid DESC')
      .all(travellerId) as QuoteRow[];
    return rows.map(row => toView(row));
  }
}

function toView(row: QuoteRow): QuoteView {
  const lines = JSON.parse(row.lines_json) as QuoteLine[];
  const from = parseDay(row.check_in) as Date;
  const to = parseDay(row.check_out) as Date;
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: (to.getTime() - from.getTime()) / DAY_MS,
    lines,
    total: totalOf(lines),
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
    validUntil: row.valid_until,
  };
}
