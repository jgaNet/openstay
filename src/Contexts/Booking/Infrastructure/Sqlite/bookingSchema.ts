/**
 * The bookings' table, created with the application's database. A traveller's Idempotency-Key is unique among that
 * traveller's bookings: a repeated key answers the booking it made (docs/adr/0006-booking-and-the-nights-it-takes.md).
 * A request keeps the moment its host's time runs out in `expires_at`; its status changes with its host's decision or its
 * expiry, each at a version of its own (docs/adr/0007-requests-and-the-nights-they-hold.md). A cancelled booking keeps who cancelled it, when, and
 * what is owed back, in `cancelled_by`, `cancelled_at` and `refundable` (docs/adr/0008-cancelling-a-booking.md).
 * Every change of a booking's state is kept in `booking_history`, one row per step, in the same transaction as the change
 * (docs/adr/0009-the-booking-history-and-contact-details.md). A booking with no rows there predates the history and reads
 * from its stored state. Every version of the conditions a booking was under is kept in `booking_conditions`, one row per
 * version, written with the booking and never changed (docs/adr/0026-the-conditions-as-they-were-accepted.md). The moment its
 * payment was made, once the provider said so, is `paid_at` (docs/adr/0029-paying-a-booking.md); the moment it must be paid by, set
 * when the booking is confirmed, is `payment_due_by`, and a booking not paid by then lapses (docs/adr/0032-unpaid-bookings-lapse.md).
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
    house_pets INTEGER NOT NULL DEFAULT 0,
    house_smoking INTEGER NOT NULL DEFAULT 0,
    house_events INTEGER NOT NULL DEFAULT 0,
    house_check_in_from TEXT NOT NULL DEFAULT '15:00',
    house_check_out_before TEXT NOT NULL DEFAULT '11:00',
    idempotency_key TEXT,
    status TEXT NOT NULL,
    expires_at TEXT,
    cancelled_by TEXT,
    cancelled_at TEXT,
    refundable INTEGER,
    paid_at TEXT,
    payment_due_by TEXT,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL,
    UNIQUE (traveller_id, idempotency_key)
  );
  CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id, created_at);
  CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id, created_at);
  CREATE INDEX IF NOT EXISTS bookings_unpaid_by_deadline ON bookings (status, payment_due_by);
  CREATE INDEX IF NOT EXISTS bookings_requested_by_expiry ON bookings (status, expires_at);
  CREATE TABLE IF NOT EXISTS booking_history (
    booking_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    status TEXT NOT NULL,
    made_by TEXT,
    made_at TEXT NOT NULL,
    PRIMARY KEY (booking_id, seq)
  );
  CREATE TABLE IF NOT EXISTS booking_conditions (
    booking_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    since TEXT NOT NULL,
    made_by TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    lines TEXT NOT NULL,
    cancellation_policy TEXT NOT NULL,
    house_pets INTEGER NOT NULL DEFAULT 0,
    house_smoking INTEGER NOT NULL DEFAULT 0,
    house_events INTEGER NOT NULL DEFAULT 0,
    house_check_in_from TEXT NOT NULL DEFAULT '15:00',
    house_check_out_before TEXT NOT NULL DEFAULT '11:00',
    PRIMARY KEY (booking_id, version)
  );
`;
