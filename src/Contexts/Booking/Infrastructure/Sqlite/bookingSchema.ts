/**
 * The bookings' table, created with the application's database. A traveller's Idempotency-Key is unique among that
 * traveller's bookings: a repeated key answers the booking it made (docs/adr/0006-booking-and-the-nights-it-takes.md).
 */
export const bookingSchema = `
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY,
    quote_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    lines TEXT NOT NULL,
    total INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    idempotency_key TEXT,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (traveller_id, idempotency_key)
  );
  CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id, created_at);
  CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id, created_at);
`;
