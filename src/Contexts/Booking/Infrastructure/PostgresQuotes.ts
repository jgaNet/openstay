import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';
import { Quote, QuoteSnapshot } from '@Contexts/Booking/Domain/Quote/Quote';
import { HouseRules, QuoteLine, QuoteNight } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/** The house rules a quote made before they were kept get: the unset rules, as a listing shows them until its host declares them. */
export const UNSET_HOUSE_RULES_JSON = `'{"pets":false,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}'`;

/**
 * One row a quote. Its lines and its house rules are kept as they were given, so a later change of the listing cannot reach them.
 * `seq` is the order the rows were stored in, kept for the list that reads the most recently given first.
 */
export const QUOTES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS quotes (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    house_rules_json TEXT NOT NULL DEFAULT ${UNSET_HOUSE_RULES_JSON},
    lines_json TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    version INTEGER NOT NULL,
    seq BIGSERIAL
  );
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS code TEXT;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS nightly_prices_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS children INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sleepers INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX IF NOT EXISTS quotes_by_traveller ON quotes (traveller_id);
`;

export type QuoteRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  children: number;
  sleepers: number;
  cancellation_policy: string;
  house_rules_json: string;
  lines_json: string;
  nightly_prices_json: string;
  valid_until: string;
  code: string | null;
  currency: string;
  version: number;
  seq: number;
};

/**
 * The quotes in the database. A quote is written once, when it is given: its version is 0 until then, and it is
 * stored at 1. A quote is never changed, so a second save of one is refused as a conflict rather than applied.
 */
export class PostgresQuotes implements IQuoteRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('booking', QUOTES_SCHEMA);
  }

  async findById(id: string): Promise<Quote | null> {
    const row = await this.database.get<QuoteRow>('SELECT * FROM quotes WHERE id = ?', id);
    return row ? Quote.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(quote: Quote): Promise<IResult<undefined>> {
    const s = quote.toSnapshot();
    if (quote.version !== 0) {
      return Result.fail(
        new ConcurrencyConflictException('Booking', 'A quote is never changed once given', { id: s.id }),
      );
    }

    await this.database.run(
      'INSERT INTO quotes (id, listing_id, traveller_id, check_in, check_out, guests, children, sleepers, cancellation_policy, house_rules_json, lines_json, nightly_prices_json, valid_until, code, currency, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      s.id,
      s.listingId,
      s.travellerId,
      s.checkIn,
      s.checkOut,
      s.guests,
      s.children,
      s.sleepers ?? 0,
      s.cancellationPolicy,
      JSON.stringify(s.houseRules),
      JSON.stringify(s.lines),
      JSON.stringify(s.nightlyPrices),
      s.validUntil,
      s.code,
      s.currency,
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
    children: row.children,
    sleepers: row.sleepers ?? 0,
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules_json) as HouseRules,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    nightlyPrices: JSON.parse(row.nightly_prices_json) as QuoteNight[],
    validUntil: row.valid_until,
    code: row.code,
    currency: row.currency,
    version: row.version,
  };
}
