import { IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { IQuotes } from '@Contexts/Booking/Application/Ports/IQuotes';
import { QuoteReadModel } from '@Contexts/Booking/Application/ReadModel/QuoteReadModel';
import {
  DEFAULT_HOUSE_RULES,
  HouseRules,
  Quote,
  QuotedNight,
  QuoteLine,
  QuoteSnapshot,
} from '@Contexts/Booking/Domain/Quote/Quote';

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
  nightly_prices: string;
  cancellation_policy: string;
  house_rules: string;
  created_at: string;
  valid_until: string;
  promotion_code: string | null;
};

const COLUMNS = `id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
  nightly_prices, cancellation_policy, house_rules, created_at, valid_until, promotion_code`;

/**
 * The quotes in the application's database: one row per quote, written once. Its lines are kept as they were given, so a
 * quote reads back exactly as it was frozen (ADR 6), and a booking loads it to book from it (ADR 7).
 */
export class PostgresQuotes implements IQuotes, IQuoteQueries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS booking',
      `CREATE TABLE IF NOT EXISTS booking.quotes (
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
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
        house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}',
        created_at TEXT NOT NULL,
        valid_until TEXT NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS quotes_by_traveller ON booking.quotes (traveller_id)',
      // A quote made before house rules existed was given to a listing with none declared: the rules it has until its host declares them.
      `ALTER TABLE booking.quotes ADD COLUMN IF NOT EXISTS house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}'`,
      // A quote made before promotion codes applied none (feature 43).
      'ALTER TABLE booking.quotes ADD COLUMN IF NOT EXISTS promotion_code TEXT',
      // A quote made before each night's price was kept has none: it reads with no nights, as it was frozen (feature 44).
      "ALTER TABLE booking.quotes ADD COLUMN IF NOT EXISTS nightly_prices TEXT NOT NULL DEFAULT '[]'",
    );
  }

  async save(quote: Quote): Promise<IResult<unknown>> {
    const s = quote.toSnapshot();
    await this.database.query(
      `INSERT INTO booking.quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
         cancellation_policy, house_rules, created_at, valid_until, promotion_code, nightly_prices)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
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
        JSON.stringify(s.houseRules),
        s.createdAt,
        s.validUntil,
        s.code,
        JSON.stringify(s.nightlyPrices),
      ],
    );
    return Result.ok();
  }

  async load(id: string): Promise<Quote | null> {
    const row = await this.row(id);
    if (!row) return null;
    return Quote.fromSnapshot(toSnapshot(row));
  }

  async findById(id: string): Promise<QuoteReadModel | null> {
    const row = await this.row(id);
    return row ? toReadModel(row) : null;
  }

  async findByTraveller(travellerId: string): Promise<QuoteReadModel[]> {
    const { rows } = await this.database.query<QuoteRow>(
      `SELECT ${COLUMNS} FROM booking.quotes WHERE traveller_id = $1 ORDER BY seq DESC`,
      [travellerId],
    );
    return rows.map(toReadModel);
  }

  private async row(id: string): Promise<QuoteRow | null> {
    const { rows } = await this.database.query<QuoteRow>(`SELECT ${COLUMNS} FROM booking.quotes WHERE id = $1`, [id]);
    return rows[0] ?? null;
  }
}

function toReadModel(row: QuoteRow): QuoteReadModel {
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
    nightlyPrices: JSON.parse(row.nightly_prices) as QuotedNight[],
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    validUntil: row.valid_until,
    code: row.promotion_code,
  };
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
    nightlyPrices: JSON.parse(row.nightly_prices) as QuotedNight[],
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    createdAt: row.created_at,
    validUntil: row.valid_until,
    code: row.promotion_code,
  };
}
