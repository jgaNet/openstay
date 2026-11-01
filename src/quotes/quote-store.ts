import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { HouseRules } from '../listings/house-rules';
import type { CancellationPolicy } from '../listings/listing';
import type { Quote, QuoteLine } from './quote';

interface QuoteRow {
  id: string;
  listing_id: string;
  requester_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  lines: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  valid_until: string;
  house_rules: string;
}

/** A quote as kept, with the account that asked for it. */
export interface StoredQuote {
  readonly quote: Quote;
  readonly requesterId: string;
}

function toQuote(row: QuoteRow): Quote {
  return {
    id: row.id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: row.nights,
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    validUntil: row.valid_until,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
  };
}

/** Reads and writes quotes in the database. A quote is written once and never changed. */
export class QuoteStore {
  constructor(private readonly db: DatabaseSync) {}

  /** Keeps `quote` as the requester's, and returns its id. `quote` carries no id yet. */
  create(requesterId: string, quote: Omit<Quote, 'id'>): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO quotes (id, listing_id, requester_id, check_in, check_out, guests, nights, lines, total,
                             cancellation_policy, created_at, valid_until, house_rules)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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
      );
    return id;
  }

  /** The quotes the account asked for, the most recently given first. */
  listByRequester(requesterId: string): Quote[] {
    const rows = this.db
      .prepare('SELECT * FROM quotes WHERE requester_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(requesterId) as unknown as QuoteRow[];
    return rows.map(toQuote);
  }

  find(id: string): StoredQuote | undefined {
    const row = this.db.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as QuoteRow | undefined;
    if (!row) {
      return undefined;
    }
    return { requesterId: row.requester_id, quote: toQuote(row) };
  }
}
