import { IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IQuoteQueries } from '@Contexts/Booking/Application/Ports/IQuoteQueries';
import { IQuotes } from '@Contexts/Booking/Application/Ports/IQuotes';
import { QuoteReadModel } from '@Contexts/Booking/Application/ReadModel/QuoteReadModel';
import { DEFAULT_HOUSE_RULES, HouseRules, Quote, QuoteLine, QuoteSnapshot } from '@Contexts/Booking/Domain/Quote/Quote';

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
  house_rules: string;
  created_at: string;
  valid_until: string;
};

const COLUMNS = `id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
  cancellation_policy, house_rules, created_at, valid_until`;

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
        house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}',
        created_at TEXT NOT NULL,
        valid_until TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS quotes_by_traveller ON quotes (traveller_id);
    `);

    // A quote made before house rules existed was given to a listing with none declared: the rules it has until its host declares them.
    const columns = (database.connection.prepare('PRAGMA table_info(quotes)').all() as { name: string }[]).map(
      c => c.name,
    );
    if (!columns.includes('house_rules')) {
      database.connection.exec(
        `ALTER TABLE quotes ADD COLUMN house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}';`,
      );
    }
  }

  async save(quote: Quote): Promise<IResult<unknown>> {
    const s = quote.toSnapshot();
    this.database.connection
      .prepare(
        `INSERT INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
           cancellation_policy, house_rules, created_at, valid_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        JSON.stringify(s.houseRules),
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
    return row ? toReadModel(row) : null;
  }

  async findByTraveller(travellerId: string): Promise<QuoteReadModel[]> {
    const rows = this.database.connection
      .prepare(`SELECT ${COLUMNS} FROM quotes WHERE traveller_id = ? ORDER BY rowid DESC`)
      .all(travellerId) as QuoteRow[];
    return rows.map(toReadModel);
  }

  private row(id: string): QuoteRow | null {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM quotes WHERE id = ?`).get(id) as
      QuoteRow | undefined;
    return row ?? null;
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
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    validUntil: row.valid_until,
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
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    createdAt: row.created_at,
    validUntil: row.valid_until,
  };
}
