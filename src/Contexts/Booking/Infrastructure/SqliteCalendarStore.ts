import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

/**
 * The calendar tables, which the repository writes and the queries read. A row of `calendar_nights` is a
 * night a listing cannot give, and its `reason` says why: `blocked` by its host, or `booked`, with the
 * `booking_id` of the booking that took it and, for a request, the `held_until` time after which the
 * night is free again. The primary key holds a night to one row: the database
 * itself never gives a night twice. A night without a row is free.
 */
export function calendarTables(source: SqliteDataSource): SqliteDataSource {
  source.database.exec(`CREATE TABLE IF NOT EXISTS calendar_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT 'blocked',
    booking_id TEXT,
    held_until TEXT,
    PRIMARY KEY (listing_id, night)
  )`);
  // A file written before the nights had a reason: its rows, if any, could only be blocked nights.
  const columns = source.database.prepare('PRAGMA table_info(calendar_nights)').all() as { name: string }[];
  if (!columns.some(({ name }) => name === 'reason')) {
    source.database.exec("ALTER TABLE calendar_nights ADD COLUMN reason TEXT NOT NULL DEFAULT 'blocked'");
  }
  if (!columns.some(({ name }) => name === 'booking_id')) {
    source.database.exec('ALTER TABLE calendar_nights ADD COLUMN booking_id TEXT');
  }
  // A file written before requests: every booked night it holds is taken for good.
  if (!columns.some(({ name }) => name === 'held_until')) {
    source.database.exec('ALTER TABLE calendar_nights ADD COLUMN held_until TEXT');
  }
  source.database.exec(`CREATE TABLE IF NOT EXISTS listing_calendars (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  )`);
  return source;
}

/** The SQL condition a row of `calendar_nights` meets when it still keeps its night at the time `?` (ISO). */
export const NIGHT_STILL_TAKEN = '(held_until IS NULL OR held_until > ?)';
