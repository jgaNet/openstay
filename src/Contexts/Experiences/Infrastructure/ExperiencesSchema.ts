/**
 * The Experiences tables (ADR 167, ADR 168). An experience is one row: its organiser, its status, what it says of itself (its
 * categories one JSON array, kept as text), its place (its point in two columns, null until it is placed, which the search bounds a box
 * on) and its access mode, its opening hours, its best times, its photos in order and its translations (each one JSON document, kept as
 * text), its indicative price in four columns (whether it is free, per adult, per child and its currency, which a search on price
 * compares; all null until it is priced), when it was unpublished and archived, when moderation suspended it (null while it is
 * not), and the version it was saved at (CONC-OPTIMISTIC). An occurrence is a row of its own: its experience, its organiser, its local times and the zone they are read in,
 * its instants in UTC (ISO 8601 text, cast where a search compares them), its capacity, its status and its version.
 */
export const EXPERIENCES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS experiences (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    organisation_id TEXT,
    status TEXT NOT NULL,
    default_language TEXT,
    title TEXT,
    description TEXT,
    categories_json TEXT NOT NULL DEFAULT '[]',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    address TEXT,
    city TEXT,
    country TEXT,
    time_zone TEXT,
    access_mode TEXT,
    booking_url TEXT,
    drafted_at TEXT NOT NULL,
    published_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS experiences_by_account ON experiences (account_id, seq);
  CREATE INDEX IF NOT EXISTS experiences_by_organisation ON experiences (organisation_id, seq);
  CREATE INDEX IF NOT EXISTS experiences_published_by_point ON experiences (latitude, longitude) WHERE status = 'published';
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS opening_hours_json TEXT;
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS best_times_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS photos_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS translations_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS price_free BOOLEAN;
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS price_per_adult INTEGER;
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS price_per_child INTEGER;
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS price_currency TEXT;
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS unpublished_at TEXT;
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS archived_at TEXT;
  ALTER TABLE experiences ADD COLUMN IF NOT EXISTS suspended_at TEXT;
  CREATE TABLE IF NOT EXISTS experience_occurrences (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    experience_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    organisation_id TEXT,
    time_zone TEXT NOT NULL,
    local_start TEXT NOT NULL,
    local_end TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    capacity INTEGER,
    status TEXT NOT NULL,
    scheduled_at TEXT NOT NULL,
    cancelled_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS experience_occurrences_by_experience ON experience_occurrences (experience_id, starts_at);
`;
