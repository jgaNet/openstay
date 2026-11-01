import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { QuoteSnapshot } from '@Contexts/Booking/Domain/Quote/Quote';

export type QuoteRow = {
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
  quoted_at: string;
  valid_until: string;
  version: number;
};

/** The `quotes` table, which the repository writes and the queries read; the lines are kept as JSON. */
export function quotesTable(source: SqliteDataSource): SqliteDataSource {
  source.database.exec(`CREATE TABLE IF NOT EXISTS quotes (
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
    quoted_at TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    version INTEGER NOT NULL
  )`);
  return source;
}

export function toSnapshot(row: QuoteRow): QuoteSnapshot {
  return {
    id: row.id,
    travellerId: row.traveller_id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines),
    cancellationPolicy: row.cancellation_policy,
    quotedAt: row.quoted_at,
    validUntil: row.valid_until,
    version: row.version,
  };
}
