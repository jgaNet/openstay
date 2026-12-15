/**
 * The Distribution tables (ADR 151), in its own schema. A connection is one row, its mapping, what it applied, the updates it received
 * and its activity each one JSON array or object kept as text; the bookings it told, or noted as not told, are one row each, so that a
 * booking finds its connection. Each connection row carries the version it was saved at (CONC-OPTIMISTIC). A property of a channel
 * manager is connected to one establishment at most, but for disconnected ones: the store holds it too (ADR 156), so that two
 * connections racing for one property cannot both be written.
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
  CREATE INDEX IF NOT EXISTS channel_connections_by_property ON channel_connections (channel, property_id);
  CREATE UNIQUE INDEX IF NOT EXISTS channel_connections_one_live_per_property
    ON channel_connections (channel, property_id) WHERE status <> 'disconnected';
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
