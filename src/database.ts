import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_ARRIVAL_DAYS } from './listings/arrival-days';
import { DEFAULT_HOUSE_RULES } from './listings/house-rules';
import { cityKey } from './listings/listings';
import { DEFAULT_PAYMENT_TTL_SECONDS } from './payments/booking-payments';

/** The house rules as a column holds them until a host declares some: the defaults, as JSON (which has no quote marks). */
const DEFAULT_HOUSE_RULES_JSON = JSON.stringify(DEFAULT_HOUSE_RULES);
/** A list of days as a column holds it until a host declares one: every day, as JSON. */
const ALL_DAYS_JSON = JSON.stringify(DEFAULT_ARRIVAL_DAYS.checkInDays);

/** Adds a column a database written before it was introduced does not have yet. */
function addColumnIfMissing(database: DatabaseSync, table: string, column: string, definition: string) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
  if (!columns.some(existing => existing.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

/**
 * Opens the SQLite database at `path` (or `:memory:`) and makes sure its tables exist. Every write
 * is committed when its statement finishes, so a server stopped abruptly keeps what it answered. A confirmed
 * booking is due its payment `paymentTtlSeconds` after its confirmation, which is what its rows are given when
 * they are written without one (see `payment_due_at`).
 */
export function openDatabase(path: string, paymentTtlSeconds = DEFAULT_PAYMENT_TTL_SECONDS): DatabaseSync {
  const database = new DatabaseSync(path);
  // Several servers may share the file: a server that finds it locked waits up to 5 seconds rather than failing.
  database.exec('PRAGMA busy_timeout = 5000;');
  database.exec('PRAGMA journal_mode = WAL;');
  database.exec('PRAGMA foreign_keys = ON;');
  database.exec(`
    -- The payout account a host opened with the payment provider: one per host, kept as the provider gave it. Its status
    -- changes only when the provider says so, by a webhook; status_at is the time of the last such event applied.
    CREATE TABLE IF NOT EXISTS payout_accounts (
      host_id TEXT PRIMARY KEY REFERENCES accounts(id),
      id TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      onboarding_url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      email_key TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      roles TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS listings (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL REFERENCES accounts(id),
      title TEXT NOT NULL,
      city TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      nightly_price INTEGER NOT NULL,
      cleaning_fee INTEGER NOT NULL,
      cancellation_policy TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS blocked_nights (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      PRIMARY KEY (listing_id, night)
    );
    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      traveller_id TEXT NOT NULL REFERENCES accounts(id),
      listing_id TEXT NOT NULL REFERENCES listings(id),
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      guests INTEGER NOT NULL,
      nights INTEGER NOT NULL,
      lines TEXT NOT NULL,
      total INTEGER NOT NULL,
      cancellation_policy TEXT NOT NULL,
      created_at TEXT NOT NULL,
      valid_until TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      quote_id TEXT NOT NULL REFERENCES quotes(id),
      listing_id TEXT NOT NULL REFERENCES listings(id),
      traveller_id TEXT NOT NULL REFERENCES accounts(id),
      host_id TEXT NOT NULL REFERENCES accounts(id),
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      guests INTEGER NOT NULL,
      lines TEXT NOT NULL,
      total INTEGER NOT NULL,
      cancellation_policy TEXT NOT NULL,
      status TEXT NOT NULL,
      idempotency_key TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (traveller_id, idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS booked_nights (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      PRIMARY KEY (listing_id, night)
    );
    CREATE TABLE IF NOT EXISTS booking_history (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      status TEXT NOT NULL,
      by_account TEXT,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS booking_history_by_booking ON booking_history (booking_id, seq);
    -- The conditions a booking was under, one version each: the booking's own, then one per change of its dates. A row
    -- is written once and never changed, so a version reads the same whatever the booking or the listing does afterwards.
    CREATE TABLE IF NOT EXISTS booking_conditions (
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      version INTEGER NOT NULL,
      since TEXT NOT NULL,
      by_account TEXT NOT NULL REFERENCES accounts(id),
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      guests INTEGER NOT NULL,
      lines TEXT NOT NULL,
      total INTEGER NOT NULL,
      cancellation_policy TEXT NOT NULL,
      house_rules TEXT NOT NULL,
      PRIMARY KEY (booking_id, version)
    );
    -- The published listings an account saved. Saving one already saved keeps its first time.
    CREATE TABLE IF NOT EXISTS favourites (
      account_id TEXT NOT NULL REFERENCES accounts(id),
      listing_id TEXT NOT NULL REFERENCES listings(id),
      saved_at TEXT NOT NULL,
      PRIMARY KEY (account_id, listing_id)
    );
    -- The nightly price a host set for one night of a listing. A night with no row costs the listing's nightly price.
    CREATE TABLE IF NOT EXISTS seasonal_prices (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      nightly_price INTEGER NOT NULL,
      PRIMARY KEY (listing_id, night)
    );
    -- The notice to a booking's host, written with the booking. It is kept until the notification service accepts it.
    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
      host_id TEXT NOT NULL REFERENCES accounts(id),
      kind TEXT NOT NULL,
      created_at TEXT NOT NULL,
      accepted_at TEXT
    );
    -- A hold: a stay a traveller keeps for a while, so that nobody else takes its nights. It ends at expires_at, or when
    -- it is released or used up, and its nights are then in held_nights no more.
    CREATE TABLE IF NOT EXISTS holds (
      id TEXT PRIMARY KEY,
      traveller_id TEXT NOT NULL REFERENCES accounts(id),
      listing_id TEXT NOT NULL REFERENCES listings(id),
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      guests INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    -- An organisation a professional host keeps its listings in: its owner is the host who created it.
    CREATE TABLE IF NOT EXISTS organisations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES accounts(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, created_at);
    -- The accounts an organisation's owner brings in, each as a manager or a viewer. The owner is no member.
    CREATE TABLE IF NOT EXISTS organisation_members (
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      account_id TEXT NOT NULL REFERENCES accounts(id),
      role TEXT NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (organisation_id, account_id)
    );
    CREATE INDEX IF NOT EXISTS organisation_members_by_account ON organisation_members (account_id);
    -- The nights a hold holds: one hold per night, whoever holds it.
    CREATE TABLE IF NOT EXISTS held_nights (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      hold_id TEXT NOT NULL REFERENCES holds(id),
      PRIMARY KEY (listing_id, night)
    );
    -- A payment of a booking's total, asked of the provider. Its status is opening (asked, the provider not yet answered
    -- with its id), pending (under way at the provider), requires_action (the provider waits for the traveller to act at
    -- action_url), succeeded (paid, with the fee the provider took), failed, or declared (the host says the booking was paid directly,
    -- with no provider payment behind it: provider_id stays NULL and nothing is verified).
    -- A booking has at most one live payment (opening, pending, requires_action, succeeded or declared); a failed one leaves the way to pay again.
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      provider_id TEXT UNIQUE,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      pay_url TEXT,
      fee INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS payments_by_booking ON payments (booking_id);
    -- The provider's webhook events this application has applied, by the event's own id. A row is written in the same
    -- transaction as the change the event makes, so an event is either applied and recorded, or neither.
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      received_at TEXT NOT NULL
    );
    -- A refund of a payment, asked of the provider with the booking as its reference. Its status is opening (not yet answered
    -- with its id), pending (under way at the provider), succeeded or failed. An automatic refund (by_account NULL) is the one a
    -- lapse or a cancellation makes: a payment has at most one live automatic refund (opening or pending), and a failed one
    -- leaves the way to ask again. A host's refund (by_account set, with its reason) is one the host chose, of any paid booking.
    CREATE TABLE IF NOT EXISTS refunds (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL REFERENCES payments(id),
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      provider_id TEXT UNIQUE,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS refunds_by_payment ON refunds (payment_id);
    CREATE INDEX IF NOT EXISTS refunds_by_booking ON refunds (booking_id, created_at);
    -- A payout of a paid booking to its host's enabled account at the provider, with the booking as its reference. Its status is
    -- opening (asked, not yet answered with its id), pending (under way at the provider), paid (the provider said so) or failed
    -- (the provider said it failed, so the booking is owed again). A booking has at most one live payout (opening, pending or paid).
    CREATE TABLE IF NOT EXISTS payouts (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      host_id TEXT NOT NULL REFERENCES accounts(id),
      account_id TEXT NOT NULL REFERENCES payout_accounts(id),
      provider_id TEXT UNIQUE,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS payouts_one_live_per_booking ON payouts (booking_id)
      WHERE status IN ('opening', 'pending', 'paid');
    CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, created_at);
    -- A dispute of a payment, raised by the traveller's bank and reported by the provider, with the provider's own id. Its status is
    -- open (the provider said it was created), won or lost (the provider said it closed so). A dispute reported closed before it
    -- was reported created is kept as closed, and a dispute created after it was closed does not reopen it.
    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL REFERENCES payments(id),
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      provider_id TEXT NOT NULL UNIQUE,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      settled_at TEXT
    );
    CREATE INDEX IF NOT EXISTS disputes_by_payment ON disputes (payment_id);
    -- Dropped and made again, so a database made before declared was a status keeps the same rule as a new one.
    DROP INDEX IF EXISTS payments_one_live_per_booking;
    CREATE UNIQUE INDEX payments_one_live_per_booking ON payments (booking_id)
      WHERE status IN ('opening', 'pending', 'requires_action', 'succeeded', 'declared');
  `);
  // The address where the traveller acts when the provider asks for strong authentication (requires_action).
  addColumnIfMissing(database, 'payments', 'action_url', 'TEXT');
  // When the provider said a payment succeeded, a refund succeeded, or a payout was paid: the time of its webhook, as the provider
  // gave it. NULL for a row settled before this was kept; the statement then reads its creation time instead.
  addColumnIfMissing(database, 'payments', 'settled_at', 'TEXT');
  addColumnIfMissing(database, 'refunds', 'settled_at', 'TEXT');
  addColumnIfMissing(database, 'payouts', 'settled_at', 'TEXT');
  // A host's refund says why it is given, and which account gave it. Both NULL for an automatic refund (a lapse's or a cancellation's).
  addColumnIfMissing(database, 'refunds', 'reason', 'TEXT');
  addColumnIfMissing(database, 'refunds', 'by_account', 'TEXT REFERENCES accounts(id)');
  // The columns a search reads: the city as it is compared, and when a listing was first published.
  addColumnIfMissing(database, 'listings', 'city_key', 'TEXT');
  addColumnIfMissing(database, 'listings', 'published_at', 'TEXT');
  // The shortest and the longest stay, in nights, until the host sets them: 1 and 365.
  addColumnIfMissing(database, 'listings', 'min_nights', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(database, 'listings', 'max_nights', 'INTEGER NOT NULL DEFAULT 365');
  // The city's tourist tax per guest and per night, in cents: 0 until the host declares one.
  addColumnIfMissing(database, 'listings', 'tourist_tax', 'INTEGER NOT NULL DEFAULT 0');
  // The discounts for a longer stay, as whole percentages: a weekly one and a monthly one, both 0 until the host sets them.
  addColumnIfMissing(database, 'listings', 'weekly_discount', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(database, 'listings', 'monthly_discount', 'INTEGER NOT NULL DEFAULT 0');
  // A request waits for its host until its expiry time, and a booking's mode is kept on the listing.
  addColumnIfMissing(database, 'bookings', 'expires_at', 'TEXT');
  addColumnIfMissing(database, 'listings', 'booking_mode', "TEXT NOT NULL DEFAULT 'instant'");
  // A cancelled booking says who cancelled it, when, and what it owes back (cents), set when it is cancelled.
  addColumnIfMissing(database, 'bookings', 'cancelled_by', 'TEXT');
  addColumnIfMissing(database, 'bookings', 'cancelled_at', 'TEXT');
  addColumnIfMissing(database, 'bookings', 'refundable', 'INTEGER');
  // When a confirmed booking's payment is due: PAYMENT_TTL_SECONDS after its confirmation. NULL while it is a request or declined.
  addColumnIfMissing(database, 'bookings', 'payment_due_at', 'TEXT');
  // A listing's amenities (a JSON list, none until declared) and house rules (JSON, the defaults until declared).
  addColumnIfMissing(database, 'listings', 'amenities', "TEXT NOT NULL DEFAULT '[]'");
  addColumnIfMissing(database, 'listings', 'house_rules', `TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES_JSON}'`);
  // The house rules a quote was given with, and that a booking keeps from its quote. Rows written before this were
  // given under the defaults, since no listing had declared any.
  addColumnIfMissing(database, 'quotes', 'house_rules', `TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES_JSON}'`);
  addColumnIfMissing(database, 'bookings', 'house_rules', `TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES_JSON}'`);
  // How much notice a stay needs and how far ahead it may start, in days from today: 0 and 365 until the host sets them.
  addColumnIfMissing(database, 'listings', 'min_notice_days', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(database, 'listings', 'max_advance_days', 'INTEGER NOT NULL DEFAULT 365');
  // The days of the week a stay may start on and end on, as JSON lists: every day until the host sets them.
  addColumnIfMissing(database, 'listings', 'check_in_days', `TEXT NOT NULL DEFAULT '${ALL_DAYS_JSON}'`);
  addColumnIfMissing(database, 'listings', 'check_out_days', `TEXT NOT NULL DEFAULT '${ALL_DAYS_JSON}'`);
  // Where a listing is, in degrees: both NULL until its host places it. A search by area reads them.
  addColumnIfMissing(database, 'listings', 'latitude', 'REAL');
  addColumnIfMissing(database, 'listings', 'longitude', 'REAL');
  database.exec('CREATE INDEX IF NOT EXISTS listings_by_location ON listings (latitude, longitude);');
  // The organisation a listing belongs to, if any: none until its owner moves it in.
  addColumnIfMissing(database, 'listings', 'organisation_id', 'TEXT REFERENCES organisations(id)');
  database.exec('CREATE INDEX IF NOT EXISTS listings_by_organisation ON listings (organisation_id);');

  // A booking written before its history was kept gets one entry, the state it was in: by its traveller when it is a
  // request, by its host when declined, by whoever cancelled it, and by nobody otherwise. Its time is the one stored
  // with that state, or when it was made when no other is kept.
  database.exec(`
    INSERT INTO booking_history (booking_id, status, by_account, at)
    SELECT b.id, b.status,
           CASE b.status
             WHEN 'requested' THEN b.traveller_id
             WHEN 'declined' THEN b.host_id
             WHEN 'cancelled' THEN CASE b.cancelled_by WHEN 'traveller' THEN b.traveller_id WHEN 'host' THEN b.host_id END
           END,
           CASE b.status
             WHEN 'cancelled' THEN COALESCE(b.cancelled_at, b.created_at)
             WHEN 'expired' THEN COALESCE(b.expires_at, b.created_at)
             ELSE b.created_at
           END
      FROM bookings b
     WHERE NOT EXISTS (SELECT 1 FROM booking_history h WHERE h.booking_id = b.id);
  `);

  // The nights a traveller cannot book: the host has blocked them, a confirmed booking has taken them, or a request
  // still waiting for the host holds them until its time passes. Recreated each time, so a database written before
  // requests existed reads the same rule.
  // The nights taken for everyone: those blocked or booked (`taken_nights`), and those a hold keeps until its time
  // passes (`held_nights_now`). `unavailable_nights` is both, which is what a calendar and a search read. A quote or a
  // booking reads `taken_nights` and the holds of others, so the holder of a hold can still book its nights.
  database.exec(`
    DROP VIEW IF EXISTS unavailable_nights;
    DROP VIEW IF EXISTS held_nights_now;
    DROP VIEW IF EXISTS taken_nights;
    DROP VIEW IF EXISTS live_confirmed;
    -- The confirmed bookings that still hold their nights: not one whose payment is overdue and unpaid, which has lapsed
    -- (or will, at the next run). A payment that succeeded, or was declared paid by its host, holds them whatever its deadline.
    CREATE VIEW live_confirmed AS
      SELECT id FROM bookings
       WHERE status = 'confirmed'
         AND (payment_due_at IS NULL OR payment_due_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
              OR EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = bookings.id AND p.status IN ('succeeded', 'declared')));
    CREATE VIEW taken_nights AS
      SELECT listing_id, night FROM blocked_nights
      UNION
      SELECT b.listing_id, b.night FROM booked_nights b JOIN bookings k ON k.id = b.booking_id
       WHERE k.id IN (SELECT id FROM live_confirmed)
          OR (k.status = 'requested' AND k.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
    CREATE VIEW held_nights_now AS
      SELECT n.listing_id, n.night, h.traveller_id FROM held_nights n JOIN holds h ON h.id = n.hold_id
       WHERE h.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
    CREATE VIEW unavailable_nights AS
      SELECT listing_id, night FROM taken_nights
      UNION
      SELECT listing_id, night FROM held_nights_now;
  `);
  const unkeyed = database.prepare('SELECT id, city FROM listings WHERE city_key IS NULL').all() as unknown as {
    id: string;
    city: string;
  }[];
  const keep = database.prepare('UPDATE listings SET city_key = ? WHERE id = ?');
  for (const row of unkeyed) {
    keep.run(cityKey(row.city), row.id);
  }
  database.exec(`UPDATE listings SET published_at = created_at WHERE status = 'published' AND published_at IS NULL;`);

  // A booking written before its conditions were kept gets its first version from the quote it was made from: the quote
  // holds the stay it was booked for, exactly. When its dates were changed, it gets a second version: the conditions it
  // has now, since its last change. The versions between those two are not recoverable, and are not made up.
  database.exec(`
    INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
                                    cancellation_policy, house_rules)
    SELECT b.id, 1, b.created_at, b.traveller_id, q.check_in, q.check_out, q.guests, q.lines, q.total,
           q.cancellation_policy, q.house_rules
      FROM bookings b JOIN quotes q ON q.id = b.quote_id
     WHERE NOT EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = b.id);
    INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
                                    cancellation_policy, house_rules)
    SELECT b.id, 2, h.at, COALESCE(h.by_account, b.traveller_id), b.check_in, b.check_out, b.guests, b.lines, b.total,
           b.cancellation_policy, b.house_rules
      FROM bookings b JOIN booking_history h ON h.booking_id = b.id
     WHERE h.status = 'changed'
       AND h.seq = (SELECT MAX(seq) FROM booking_history WHERE booking_id = b.id AND status = 'changed')
       AND NOT EXISTS (SELECT 1 FROM booking_conditions c WHERE c.booking_id = b.id AND c.version = 2);
  `);

  // A booking confirmed before payment deadlines were kept is due its payment `paymentTtlSeconds` after the time it was
  // confirmed: its history's `confirmed` step, or when it was made when no such step is kept.
  const undated = database
    .prepare(
      `SELECT b.id, COALESCE((SELECT MIN(h.at) FROM booking_history h
                               WHERE h.booking_id = b.id AND h.status = 'confirmed'), b.created_at) AS confirmed_at
         FROM bookings b
        WHERE b.payment_due_at IS NULL AND b.status IN ('confirmed', 'cancelled')`,
    )
    .all() as unknown as { id: string; confirmed_at: string }[];
  const dueAt = database.prepare('UPDATE bookings SET payment_due_at = ? WHERE id = ?');
  for (const row of undated) {
    dueAt.run(new Date(Date.parse(row.confirmed_at) + paymentTtlSeconds * 1000).toISOString(), row.id);
  }
  return database;
}
