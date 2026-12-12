/**
 * The Hotels tables (ADR 109). An establishment is one row; a room type is one row, its units the rows of `room_type_units`, one per
 * listing at its place in the type, replaced when the type is saved: the primary key on the listing holds that a listing is a unit of
 * one type at most, whatever the code checks first. An allotment is one row, its units one JSON array in their order. Each row carries
 * the version it was saved at (CONC-OPTIMISTIC). An establishment's place on the map is its two columns, both null until it is placed
 * (the establishment-location storm), added to a database made before it; so are a room type's and an establishment's language, null when none was given, and their translations, one JSON array
 * each, kept as text, empty when they have none (ADR 126).
 */
export const HOTELS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS establishments (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    organisation_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    address TEXT NOT NULL,
    reception_from TEXT,
    reception_to TEXT,
    city TEXT NOT NULL,
    country TEXT NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL,
    opened_at TEXT NOT NULL,
    published_at TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    language TEXT,
    translations_json TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL
  );
  ALTER TABLE establishments ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
  ALTER TABLE establishments ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
  ALTER TABLE establishments ADD COLUMN IF NOT EXISTS language TEXT;
  ALTER TABLE establishments ADD COLUMN IF NOT EXISTS translations_json TEXT NOT NULL DEFAULT '[]';
  CREATE INDEX IF NOT EXISTS establishments_by_organisation ON establishments (organisation_id, seq);
  CREATE TABLE IF NOT EXISTS room_types (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    establishment_id TEXT NOT NULL REFERENCES establishments (id),
    organisation_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    language TEXT,
    translations_json TEXT NOT NULL DEFAULT '[]',
    nightly_price INTEGER NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL,
    currency TEXT NOT NULL,
    added_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE room_types ADD COLUMN IF NOT EXISTS language TEXT;
  ALTER TABLE room_types ADD COLUMN IF NOT EXISTS translations_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE room_types ADD COLUMN IF NOT EXISTS channel_closed_json TEXT NOT NULL DEFAULT '{}';
  CREATE INDEX IF NOT EXISTS room_types_by_establishment ON room_types (establishment_id, seq);
  CREATE TABLE IF NOT EXISTS room_type_units (
    listing_id TEXT PRIMARY KEY,
    room_type_id TEXT NOT NULL REFERENCES room_types (id),
    position INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS room_type_units_by_type ON room_type_units (room_type_id, position);
  CREATE TABLE IF NOT EXISTS allotments (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    room_type_id TEXT NOT NULL,
    establishment_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    unit_ids TEXT NOT NULL,
    from_night TEXT NOT NULL,
    to_night TEXT NOT NULL,
    guests INTEGER NOT NULL,
    allotted_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;
