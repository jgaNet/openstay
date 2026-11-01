import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { ListingSnapshot } from '@Contexts/Listings/Domain/Listing/DTOs';
import { ListingView } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

export type ListingRow = {
  id: string;
  host_id: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: string;
  status: string;
  drafted_at: string;
  first_published_at: string | null;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
  booking_mode: string;
  version: number;
};

/** The `listings` table, which the repository writes and the queries read. */
export function listingsTable(source: SqliteDataSource): SqliteDataSource {
  source.database.exec(`CREATE TABLE IF NOT EXISTS listings (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    title TEXT NOT NULL,
    city TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    nightly_price INTEGER NOT NULL,
    cleaning_fee INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    status TEXT NOT NULL,
    drafted_at TEXT NOT NULL,
    first_published_at TEXT,
    min_nights INTEGER NOT NULL DEFAULT 1,
    max_nights INTEGER NOT NULL DEFAULT 365,
    tourist_tax INTEGER NOT NULL DEFAULT 0,
    booking_mode TEXT NOT NULL DEFAULT 'instant',
    version INTEGER NOT NULL
  )`);
  // A file written before the stay limits had them: every listing it holds takes 1 to 365 nights.
  const columns = source.database.prepare('PRAGMA table_info(listings)').all() as { name: string }[];
  if (!columns.some(({ name }) => name === 'min_nights')) {
    source.database.exec('ALTER TABLE listings ADD COLUMN min_nights INTEGER NOT NULL DEFAULT 1');
    source.database.exec('ALTER TABLE listings ADD COLUMN max_nights INTEGER NOT NULL DEFAULT 365');
  }
  // A file written before the tourist tax: no listing it holds has declared one.
  if (!columns.some(({ name }) => name === 'tourist_tax')) {
    source.database.exec('ALTER TABLE listings ADD COLUMN tourist_tax INTEGER NOT NULL DEFAULT 0');
  }
  // A file written before the booking mode: every listing it holds is booked at once.
  if (!columns.some(({ name }) => name === 'booking_mode')) {
    source.database.exec("ALTER TABLE listings ADD COLUMN booking_mode TEXT NOT NULL DEFAULT 'instant'");
  }
  source.database.exec('CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, drafted_at)');
  source.database.exec('CREATE INDEX IF NOT EXISTS listings_by_city ON listings (status, city COLLATE NOCASE)');
  return source;
}

export function toSnapshot(row: ListingRow): ListingSnapshot {
  return {
    ...toView(row),
    draftedAt: row.drafted_at,
    firstPublishedAt: row.first_published_at,
    version: row.version,
  };
}

export function toView(row: ListingRow): ListingView {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy as ListingView['cancellationPolicy'],
    status: row.status as ListingView['status'],
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    bookingMode: row.booking_mode as ListingView['bookingMode'],
  };
}
