import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DAYS_OF_WEEK } from './listings/arrival-days';
import { DEFAULT_HOUSE_RULES } from './listings/house-rules';

/**
 * Runs `work` in one write transaction. The write lock is taken before `work` reads anything, so no other connection, in
 * this process or another one on the same file, can change what `work` checked before it writes. All its writes are
 * kept, or none if it throws. Within a transaction already, `work` joins it: the outer one keeps or undoes every write.
 */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  if (db.isTransaction) {
    return work();
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Whether `error` says a unique column or key already holds the value. Checked by shape: errors from the SQLite module
 * come from another realm.
 */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.includes('UNIQUE constraint failed')
  );
}

/**
 * The statement that makes the payments table called `name`. A payment of a booking's total at the payment provider, under
 * the provider's id. It is requires_payment until the provider's webhook says it requires action, succeeded or failed; a
 * payment that requires action has the page the traveller acts at. A booking may have several, one after another, when one
 * fails.
 */
function paymentsTable(name: string): string {
  return `CREATE TABLE IF NOT EXISTS ${name} (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('requires_payment', 'requires_action', 'succeeded', 'failed')),
      pay_url TEXT NOT NULL,
      action_url TEXT,
      fee INTEGER,
      created_at TEXT NOT NULL
    );`;
}

/**
 * The statement that makes the refunds table called `name`. A refund the provider was asked for, under the provider's id,
 * of one payment; a payment may have several, one after another, when a refund fails.
 */
function refundsTable(name: string): string {
  return `CREATE TABLE IF NOT EXISTS ${name} (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL REFERENCES payments(id),
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
      created_at TEXT NOT NULL
    );`;
}

/**
 * Opens the SQLite database at `path` (`:memory:` for a throwaway one) and makes sure its tables exist. Every write is
 * committed before the request that made it is answered, so a server stopped abruptly loses nothing acknowledged. A
 * connection waits up to five seconds for another one's write to end, so several servers may share the file.
 */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  // A commit is on disk before it is answered, even if the machine loses power straight after.
  db.exec('PRAGMA synchronous = FULL;');
  if (path !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  // Compares cities whatever their case, letters outside ASCII included: `fold_case(a) = fold_case(b)`.
  db.function('fold_case', { deterministic: true }, value => String(value).normalize('NFC').toLowerCase());
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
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
      created_at TEXT NOT NULL,
      published_at TEXT,
      min_nights INTEGER NOT NULL DEFAULT 1,
      max_nights INTEGER NOT NULL DEFAULT 365
    );
    CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, created_at);
    -- An organisation a host runs listings through. A listing belongs to one at most, set when it is moved into it.
    CREATE TABLE IF NOT EXISTS organisations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES accounts(id),
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, created_at);
    -- A collaborator of an organisation: a manager may do on its listings what their host may, a viewer only reads them.
    -- The owner is no row here. A member is added once; adding it again changes its role.
    CREATE TABLE IF NOT EXISTS organisation_members (
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      account_id TEXT NOT NULL REFERENCES accounts(id),
      role TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
      added_at TEXT NOT NULL,
      PRIMARY KEY (organisation_id, account_id)
    );
    CREATE INDEX IF NOT EXISTS organisation_members_by_account ON organisation_members (account_id);
    CREATE TABLE IF NOT EXISTS blocked_nights (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      PRIMARY KEY (listing_id, night)
    );
    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL REFERENCES listings(id),
      requester_id TEXT NOT NULL REFERENCES accounts(id),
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
      quote_id TEXT NOT NULL UNIQUE REFERENCES quotes(id),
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
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id, created_at);
    CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id, created_at);
    CREATE INDEX IF NOT EXISTS bookings_by_host ON bookings (host_id, check_in);
    CREATE UNIQUE INDEX IF NOT EXISTS bookings_by_idempotency_key
      ON bookings (traveller_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    -- A night is booked once per listing: the primary key is what keeps two bookings from taking the same night.
    CREATE TABLE IF NOT EXISTS booked_nights (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      PRIMARY KEY (listing_id, night)
    );
    -- Every change of a booking's state, in the order it was made: seq is what orders them.
    CREATE TABLE IF NOT EXISTS booking_history (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      status TEXT NOT NULL,
      by_account_id TEXT REFERENCES accounts(id),
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS booking_history_by_booking ON booking_history (booking_id, seq);
    -- Every version of the conditions a booking was under, oldest first. A version is written once and never changed.
    CREATE TABLE IF NOT EXISTS booking_conditions (
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      version INTEGER NOT NULL,
      since TEXT NOT NULL,
      by_account_id TEXT NOT NULL,
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      guests INTEGER NOT NULL,
      lines TEXT NOT NULL,
      total INTEGER NOT NULL,
      cancellation_policy TEXT NOT NULL,
      house_rules TEXT NOT NULL,
      PRIMARY KEY (booking_id, version)
    );
    -- The notice to a host about a new booking, kept until the notification service accepts it. It is written in the
    -- transaction that records the booking, so each booking has exactly one notice, or none if it was not recorded.
    CREATE TABLE IF NOT EXISTS notices (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
      host_id TEXT NOT NULL REFERENCES accounts(id),
      kind TEXT NOT NULL,
      created_at TEXT NOT NULL,
      accepted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS notices_unaccepted ON notices (seq) WHERE accepted_at IS NULL;
    -- A season: the nightly price of one night of a listing when a host set one. A night with no row costs the listing's
    -- nightly price. A later season replaces the price of a night it shares with an earlier one.
    CREATE TABLE IF NOT EXISTS seasonal_prices (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      nightly_price INTEGER NOT NULL,
      PRIMARY KEY (listing_id, night)
    );
    -- The listings an account saved. Saving one already saved changes nothing, so it keeps its first saved_at; the order
    -- of the list is by saved_at, then by rowid, which is the order the rows were inserted in.
    CREATE TABLE IF NOT EXISTS favourites (
      account_id TEXT NOT NULL REFERENCES accounts(id),
      listing_id TEXT NOT NULL REFERENCES listings(id),
      saved_at TEXT NOT NULL,
      PRIMARY KEY (account_id, listing_id)
    );
    -- A hold: the nights from check_in up to the night before check_out that a traveller holds while deciding, for
    -- guests guests, until expires_at. It is ended by its traveller's release, by a booking of theirs that shares a
    -- night with it, or by its time passing; then the row is gone and its nights are free.
    CREATE TABLE IF NOT EXISTS holds (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL REFERENCES listings(id),
      traveller_id TEXT NOT NULL REFERENCES accounts(id),
      check_in TEXT NOT NULL,
      check_out TEXT NOT NULL,
      guests INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS holds_by_listing ON holds (listing_id, check_in);
    CREATE INDEX IF NOT EXISTS holds_by_traveller ON holds (traveller_id, created_at);
    -- A host's payout account with the payment provider: one per host, opened once and kept. Its status is what the
    -- provider last said by a webhook, and starts pending.
    CREATE TABLE IF NOT EXISTS payout_accounts (
      id TEXT PRIMARY KEY,
      host_id TEXT NOT NULL UNIQUE REFERENCES accounts(id),
      status TEXT NOT NULL CHECK (status IN ('pending', 'enabled', 'disabled')),
      onboarding_url TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    ${paymentsTable('payments')}
    CREATE INDEX IF NOT EXISTS payments_by_booking ON payments (booking_id);
    -- A refund the provider was asked for, of a payment that succeeded. Its status is what the provider said last: pending
    -- until it says it succeeded or failed. A payment can have several. A refund a host asked for names its host_refunds
    -- row; the one a cancelled or lapsed booking owes names none.
    ${refundsTable('refunds')}
    -- A refund a host asked for, of one payment of a booking that succeeded: any amount, with the reason the host gave and
    -- the account that gave it. It is owed until the provider has a refund of it pending or succeeded (see the refunds).
    CREATE TABLE IF NOT EXISTS host_refunds (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      payment_id TEXT NOT NULL REFERENCES payments(id),
      amount INTEGER NOT NULL,
      reason TEXT NOT NULL,
      by_account_id TEXT NOT NULL REFERENCES accounts(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS host_refunds_by_booking ON host_refunds (booking_id, created_at);
    CREATE INDEX IF NOT EXISTS host_refunds_by_payment ON host_refunds (payment_id);
    -- A webhook event the payment provider sent, by its id, once it was handled. Its change is made in the same
    -- transaction that records it, so a delivery of an event already here changes nothing.
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      received_at TEXT NOT NULL
    );
    -- A payout OpenStay asked the provider to pay a host for one booking, under the provider's id, of the amount the
    -- provider gave back. It is pending until the provider says it is paid or failed, and both are final. A failed one
    -- is owed again and asked with a key of its own, so a booking can have several; at most one is pending or paid.
    CREATE TABLE IF NOT EXISTS payouts (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      host_id TEXT NOT NULL REFERENCES accounts(id),
      account_id TEXT NOT NULL REFERENCES payout_accounts(id),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS payouts_by_booking ON payouts (booking_id);
    CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, created_at);
    -- A booking whose host declared its payment made directly, in cash or by a transfer they arranged: at most one, kept
    -- once. OpenStay never moved that money, so it is never paid through the provider, lapses, pays out or refunds.
    CREATE TABLE IF NOT EXISTS declared_payments (
      booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
      declared_by TEXT NOT NULL REFERENCES accounts(id),
      declared_at TEXT NOT NULL
    );
    -- A dispute of a payment the traveller's bank took back, under the provider's id. It is open until the provider says it
    -- closed, won or lost, and both are final. A lost one takes its amount from the host, and the booking is not paid out.
    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL REFERENCES payments(id),
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('open', 'won', 'lost')),
      created_at TEXT NOT NULL,
      closed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS disputes_by_booking ON disputes (booking_id);
  `);
  // A payments table made before strong authentication refuses the status `requires_action`, and its check cannot be
  // changed in place: it is made again with the check and the action column, and its rows are copied across. Foreign keys
  // are off for the copy, as SQLite needs for a rebuild; the rows were checked when they were written.
  const payments = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payments'").get() as
    { sql: string } | undefined;
  if (payments !== undefined && !payments.sql.includes("'requires_action'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      transaction(db, () => {
        db.exec(`
          ALTER TABLE payments RENAME TO payments_before_action;
          DROP INDEX IF EXISTS payments_by_booking;
          ${paymentsTable('payments')}
          CREATE INDEX payments_by_booking ON payments (booking_id);
          INSERT INTO payments (id, booking_id, amount, status, pay_url, fee, created_at)
            SELECT id, booking_id, amount, status, pay_url, fee, created_at FROM payments_before_action;
          DROP TABLE payments_before_action;
        `);
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  // A refunds table made before a refund could fail, or a payment have several refunds, has one refund per payment and no
  // status check. It is made again and its rows copied across, as the payments table was.
  const refunds = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'refunds'").get() as
    { sql: string } | undefined;
  if (refunds !== undefined && !refunds.sql.includes("'succeeded'")) {
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      transaction(db, () => {
        db.exec(`
          ALTER TABLE refunds RENAME TO refunds_before_status;
          ${refundsTable('refunds')}
          INSERT INTO refunds (id, payment_id, booking_id, amount, status, created_at)
            SELECT id, payment_id, booking_id, amount, status, created_at FROM refunds_before_status;
          DROP TABLE refunds_before_status;
        `);
      });
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS refunds_by_payment ON refunds (payment_id);
    CREATE INDEX IF NOT EXISTS refunds_by_booking ON refunds (booking_id);
  `);
  // A database made before a listing column existed gets the column. A listing made before `published_at` keeps a
  // null there, read as `created_at`; one made before the stay limits takes the defaults, 1 and 365 nights; one made
  // before the tourist tax has none, 0; one made before the booking mode is `instant`, as it always was; one made before
  // the discounts has none, 0 for both.
  const addColumnsMissing = (table: string, addedColumns: [name: string, definition: string][]): void => {
    const columns = new Set(
      (db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[]).map(column => column.name),
    );
    for (const [name, definition] of addedColumns) {
      if (!columns.has(name)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition};`);
      }
    }
  };
  addColumnsMissing('listings', [
    ['published_at', 'TEXT'],
    ['min_nights', 'INTEGER NOT NULL DEFAULT 1'],
    ['max_nights', 'INTEGER NOT NULL DEFAULT 365'],
    ['tourist_tax', 'INTEGER NOT NULL DEFAULT 0'],
    ['booking_mode', "TEXT NOT NULL DEFAULT 'instant'"],
    ['amenities', "TEXT NOT NULL DEFAULT '[]'"],
    ['house_rules', `TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}'`],
    // A listing made before its location was placed has none: both coordinates stay null until the host places it.
    ['latitude', 'REAL'],
    ['longitude', 'REAL'],
    ['weekly_discount_percent', 'INTEGER NOT NULL DEFAULT 0'],
    ['monthly_discount_percent', 'INTEGER NOT NULL DEFAULT 0'],
    // A listing made before its booking window has no notice to give and takes a stay up to a year ahead.
    ['min_notice_days', 'INTEGER NOT NULL DEFAULT 0'],
    ['max_advance_days', 'INTEGER NOT NULL DEFAULT 365'],
    // A listing made before its arrival days has every day of the week for both: a stay may start and end on any day.
    ['check_in_days', `TEXT NOT NULL DEFAULT '${JSON.stringify(DAYS_OF_WEEK)}'`],
    ['check_out_days', `TEXT NOT NULL DEFAULT '${JSON.stringify(DAYS_OF_WEEK)}'`],
    // A listing made before organisations belongs to none: the column is null until the host moves it into one.
    ['organisation_id', 'TEXT REFERENCES organisations(id)'],
  ]);
  // A refund made before host refunds existed has no host refund: only a refund a host asked for names one.
  addColumnsMissing('refunds', [['host_refund_id', 'TEXT REFERENCES host_refunds(id)']]);
  // The time the provider said a payment, a refund or a payout settled, as its webhook was handled: the statement's times.
  // One made before these existed has none, so its creation stands in for it.
  addColumnsMissing('payments', [['paid_at', 'TEXT']]);
  addColumnsMissing('refunds', [['succeeded_at', 'TEXT']]);
  addColumnsMissing('payouts', [['paid_at', 'TEXT']]);
  db.exec(`
    UPDATE payments SET paid_at = created_at WHERE status = 'succeeded' AND paid_at IS NULL;
    UPDATE refunds SET succeeded_at = created_at WHERE status = 'succeeded' AND succeeded_at IS NULL;
    UPDATE payouts SET paid_at = created_at WHERE status = 'paid' AND paid_at IS NULL;
  `);
  // A quote and a booking made before house rules existed show the defaults, the rules every listing had then.
  addColumnsMissing('quotes', [['house_rules', `TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}'`]]);
  // A booking made before requests existed has no expiry: only a waiting request has one. One made before cancellations
  // has none of the cancellation columns: only a cancelled booking has them.
  addColumnsMissing('bookings', [
    ['expires_at', 'TEXT'],
    ['cancelled_by', 'TEXT'],
    ['cancelled_at', 'TEXT'],
    ['refundable', 'INTEGER'],
    ['house_rules', `TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}'`],
    // The time a booking was confirmed, from which its payment deadline counts: only a confirmed booking has one.
    ['confirmed_at', 'TEXT'],
  ]);
  db.exec('CREATE INDEX IF NOT EXISTS bookings_by_expiry ON bookings (status, expires_at);');
  db.exec('CREATE INDEX IF NOT EXISTS bookings_by_confirmation ON bookings (status, confirmed_at);');
  // A booking made before the history existed has one entry, for the state it is in now, so that its history starts
  // there. The entry's account is worked out from what the booking records: a request was made by its traveller, a
  // request declined by its host, a request accepted is the one with an expiry (a stay confirmed at once has none), a
  // cancellation was made by the party that cancelled. An expiry was made by nobody, at its expiry. The time of a
  // decline is not recorded, so the request's time stands in for it. Only a booking with no history gets one.
  db.exec(`
    INSERT INTO booking_history (booking_id, status, by_account_id, at)
    SELECT id, status,
      CASE status
        WHEN 'requested' THEN traveller_id
        WHEN 'declined' THEN host_id
        WHEN 'confirmed' THEN CASE WHEN expires_at IS NULL THEN NULL ELSE host_id END
        WHEN 'cancelled' THEN CASE WHEN cancelled_by = 'host' THEN host_id ELSE traveller_id END
        ELSE NULL
      END,
      CASE status
        WHEN 'expired' THEN COALESCE(expires_at, created_at)
        WHEN 'cancelled' THEN COALESCE(cancelled_at, created_at)
        ELSE created_at
      END
    FROM bookings
    WHERE NOT EXISTS (SELECT 1 FROM booking_history WHERE booking_history.booking_id = bookings.id);
  `);
  // A booking confirmed before its confirmation time was kept has it from its history: the time of its confirmed entry.
  db.exec(`
    UPDATE bookings SET confirmed_at = (
      SELECT booking_history.at FROM booking_history
      WHERE booking_history.booking_id = bookings.id AND booking_history.status = 'confirmed'
      ORDER BY booking_history.seq LIMIT 1)
    WHERE confirmed_at IS NULL;
  `);
  // A booking made before the conditions were kept has one version, its conditions as they are now, since it was made.
  db.exec(`
    INSERT INTO booking_conditions (booking_id, version, since, by_account_id, check_in, check_out, guests, lines, total,
                                    cancellation_policy, house_rules)
    SELECT id, 1, created_at, traveller_id, check_in, check_out, guests, lines, total, cancellation_policy, house_rules
    FROM bookings
    WHERE NOT EXISTS (SELECT 1 FROM booking_conditions WHERE booking_conditions.booking_id = bookings.id);
  `);
  return db;
}
