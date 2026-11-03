import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import type { HouseRules } from '../listings/house-rules';
import type { CancellationPolicy } from '../listings/listing';
import type { NightlyPrice, Quote, QuoteLine } from './quote';

interface QuoteRow {
  id: string;
  listing_id: string;
  requester_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  lines: string;
  nightly_prices: string | null;
  total: number;
  code: string | null;
  cancellation_policy: CancellationPolicy;
  valid_until: string;
  house_rules: string;
}

/** A quote as kept, with the account that asked for it. */
export interface StoredQuote {
  readonly quote: Quote;
  readonly requesterId: string;
}

/**
 * The nightly prices a row keeps, in date order. A row made before nightly prices were kept has none: the prices of its
 * nights were never recorded, so none are given for it, rather than guessed from the listing as it is now.
 */
export function nightlyPricesOf(stored: string | null): NightlyPrice[] {
  return stored === null ? [] : (JSON.parse(stored) as NightlyPrice[]);
}

function toQuote(row: QuoteRow): Quote {
  return {
    id: row.id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: row.nights,
    nightlyPrices: nightlyPricesOf(row.nightly_prices),
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    code: row.code,
    cancellationPolicy: row.cancellation_policy,
    validUntil: row.valid_until,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
  };
}

/** Reads and writes quotes in the database. A quote is written once and never changed. */
export class QuoteStore {
  constructor(private readonly db: Database) {}

  /** Keeps `quote` as the requester's, and returns its id. `quote` carries no id yet. */
  async create(requesterId: string, quote: Omit<Quote, 'id'>): Promise<string> {
    const id = randomUUID();
    await this.db.run(
      `INSERT INTO quotes (id, listing_id, requester_id, check_in, check_out, guests, nights, lines, total,
                           cancellation_policy, created_at, valid_until, house_rules, code, nightly_prices)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        id,
        quote.listingId,
        requesterId,
        quote.checkIn,
        quote.checkOut,
        quote.guests,
        quote.nights,
        JSON.stringify(quote.lines),
        quote.total,
        quote.cancellationPolicy,
        new Date().toISOString(),
        quote.validUntil,
        JSON.stringify(quote.houseRules),
        quote.code,
        JSON.stringify(quote.nightlyPrices),
      ],
    );
    return id;
  }

  /** The quotes the account asked for, the most recently given first. */
  async listByRequester(requesterId: string): Promise<Quote[]> {
    const rows = await this.db.all<QuoteRow>(
      'SELECT * FROM quotes WHERE requester_id = $1 ORDER BY created_at DESC, seq DESC',
      [requesterId],
    );
    return rows.map(toQuote);
  }

  async find(id: string): Promise<StoredQuote | undefined> {
    const row = await this.db.get<QuoteRow>('SELECT * FROM quotes WHERE id = $1', [id]);
    if (!row) {
      return undefined;
    }
    return { requesterId: row.requester_id, quote: toQuote(row) };
  }
}
