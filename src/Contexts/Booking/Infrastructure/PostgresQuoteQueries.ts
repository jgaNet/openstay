import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { DAY_MS, parseDay } from '@Contexts/Booking/Domain/Night';
import { IQuoteQueries } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteQueries';
import { HouseRules, QuoteLine, QuoteNight, QuoteView, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';
import { digestOfQuote } from '@Contexts/Booking/Domain/Quote/QuoteDigest';

import { QuoteRow } from './PostgresQuotes';

/** The quotes' read models, read from the table the quotes are written to. Created by PostgresQuotes. */
export class PostgresQuoteQueries implements IQuoteQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findView(id: string): Promise<QuoteView | null> {
    const row = await this.database.get<QuoteRow>('SELECT * FROM quotes WHERE id = ?', id);
    return row ? toView(row) : null;
  }

  /**
   * The traveller's quotes, the most recently given first. A quote is inserted once, when it is given, so the stored
   * order (`seq`) is the order it was given in.
   */
  async findByTraveller(travellerId: string): Promise<QuoteView[]> {
    const rows = await this.database.all<QuoteRow>(
      'SELECT * FROM quotes WHERE traveller_id = ? ORDER BY seq DESC',
      travellerId,
    );
    return rows.map(row => toView(row));
  }

  async hasValidForListing(listingId: string, at: Date): Promise<boolean> {
    const row = await this.database.get<{ id: string }>(
      'SELECT id FROM quotes WHERE listing_id = ? AND valid_until::timestamptz > ?::timestamptz LIMIT 1',
      listingId,
      at.toISOString(),
    );
    return row !== undefined;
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
    children: row.children,
    nights: (to.getTime() - from.getTime()) / DAY_MS,
    lines,
    nightlyPrices: JSON.parse(row.nightly_prices_json) as QuoteNight[],
    total: totalOf(lines),
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
    validUntil: row.valid_until,
    code: row.code,
    currency: row.currency,
    digest: digestOfQuote({
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      children: row.children,
      lines,
      currency: row.currency,
      cancellationPolicy: row.cancellation_policy,
      code: row.code,
    }),
  };
}
