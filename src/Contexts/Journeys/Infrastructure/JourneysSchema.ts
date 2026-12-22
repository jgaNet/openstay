/**
 * The journeys (ADR 195): one row per journey, its constraints kept as JSON, saved together at one version. The owner is a column of
 * its own, to list an account's journeys. The listing chosen and the quote noted, with the revision it was noted at, are references:
 * what they are is read from Listings and Booking.
 */
export const JOURNEYS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS journeys (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    status TEXT NOT NULL,
    constraints JSONB NOT NULL,
    started_at TEXT NOT NULL,
    changed_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS journeys_owner ON journeys (owner_id, changed_at);
  ALTER TABLE journeys ADD COLUMN IF NOT EXISTS listing_id TEXT;
  ALTER TABLE journeys ADD COLUMN IF NOT EXISTS quote_id TEXT;
  ALTER TABLE journeys ADD COLUMN IF NOT EXISTS quote_revision INTEGER;
`;
