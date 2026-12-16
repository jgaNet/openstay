/**
 * The Experiences tables (ADR 154, ADR 155). An experience is one row: its organiser, its status, what it says of itself (its
 * categories one JSON array, kept as text), its place (its point in two columns, null until it is placed, which the search bounds a box
 * on) and its access mode, and the version it was saved at (CONC-OPTIMISTIC).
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
`;
