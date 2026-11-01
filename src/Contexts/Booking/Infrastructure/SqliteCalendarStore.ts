import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

/**
 * The calendar tables, which the repository writes and the queries read. A row of `calendar_nights` is a
 * night a listing cannot give, and its `reason` says why: `blocked` by its host today; the nights
 * requests and bookings take will be rows of their own reasons. A night without a row is free.
 */
export function calendarTables(source: SqliteDataSource): SqliteDataSource {
  source.database.exec(`CREATE TABLE IF NOT EXISTS calendar_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT 'blocked',
    PRIMARY KEY (listing_id, night)
  )`);
  // A file written before the nights had a reason: its rows, if any, could only be blocked nights.
  const columns = source.database.prepare('PRAGMA table_info(calendar_nights)').all() as { name: string }[];
  if (!columns.some(({ name }) => name === 'reason')) {
    source.database.exec("ALTER TABLE calendar_nights ADD COLUMN reason TEXT NOT NULL DEFAULT 'blocked'");
  }
  source.database.exec(`CREATE TABLE IF NOT EXISTS listing_calendars (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  )`);
  return source;
}
