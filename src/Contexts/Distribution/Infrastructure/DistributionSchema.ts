/**
 * The Distribution tables (ADR 151), in its own schema. A connection is one row, its mapping, what it applied, the updates it received
 * and its activity each one JSON array or object kept as text; the bookings it told, or noted as not told, are one row each, so that a
 * booking finds its connection. Each connection row carries the version it was saved at (CONC-OPTIMISTIC).
 *
 * A connection is found by the hotel code Akoste drew for it (ADR 162), one per connection that is not disconnected; the property's id
 * the host gave reserves nothing any more, and the index ADR 156 held it by is dropped. A row kept before the hotel codes takes its
 * property's id as its code: it was the code the host entered in the channel manager.
 */
export const DISTRIBUTION_SCHEMA = `
  CREATE TABLE IF NOT EXISTS channel_connections (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    establishment_id TEXT NOT NULL UNIQUE,
    organisation_id TEXT NOT NULL,
    channel TEXT NOT NULL,
    property_id TEXT NOT NULL,
    status TEXT NOT NULL,
    connected_at TEXT NOT NULL,
    mappings_json TEXT NOT NULL,
    applied_json TEXT NOT NULL,
    request_ids_json TEXT NOT NULL,
    activity_json TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE channel_connections ADD COLUMN IF NOT EXISTS hotel_code TEXT;
  CREATE INDEX IF NOT EXISTS channel_connections_by_hotel_code ON channel_connections (channel, hotel_code);
  CREATE UNIQUE INDEX IF NOT EXISTS channel_connections_one_live_per_hotel_code
    ON channel_connections (channel, hotel_code) WHERE status <> 'disconnected';
  CREATE TABLE IF NOT EXISTS channel_reservations (
    seq SERIAL PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE,
    connection_id TEXT NOT NULL,
    room_type_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    total INTEGER NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL,
    reason TEXT
  );
  CREATE INDEX IF NOT EXISTS channel_reservations_by_connection ON channel_reservations (connection_id, seq);
`;

/** What changed the Distribution tables once (ADR 208): a connection kept before the hotel codes takes its property's id as its code, and the property's id reserves nothing any more. */
export const DISTRIBUTION_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-15-channel-connections-by-hotel-code',
    `
  UPDATE channel_connections SET hotel_code = property_id WHERE hotel_code IS NULL;
  DROP INDEX IF EXISTS channel_connections_one_live_per_property;
`,
  ],
  [
    '2026-12-16-channel-connections-not-by-property',
    `
  DROP INDEX IF EXISTS channel_connections_by_property;
`,
  ],
];
