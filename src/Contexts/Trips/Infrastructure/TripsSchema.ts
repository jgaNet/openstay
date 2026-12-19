/**
 * The Trips table (ADR 179). A trip is one row: its members, stages, visits and the visits proposed (ADR 189) kept as JSON arrays, saved together at one version. The
 * JSON is read as jsonb to find a trip by a member, a booking or a calendar secret; the invitation is a column of its own, unique.
 */
export const TRIPS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS trips (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    from_day TEXT NOT NULL,
    to_day TEXT NOT NULL,
    invitation TEXT NOT NULL UNIQUE,
    members JSONB NOT NULL,
    stages JSONB NOT NULL,
    visits JSONB NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE trips ADD COLUMN IF NOT EXISTS suggestions JSONB NOT NULL DEFAULT '[]'::jsonb;
  CREATE INDEX IF NOT EXISTS trips_members ON trips USING GIN (members jsonb_path_ops);
  CREATE INDEX IF NOT EXISTS trips_stages ON trips USING GIN (stages jsonb_path_ops);
`;
