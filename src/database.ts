import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { DEFAULT_ARRIVAL_DAYS } from './listings/arrival-days';
import { DEFAULT_HOUSE_RULES } from './listings/house-rules';
import { MAX_ADVANCE_DAYS } from './listings/booking-window';
import { MAX_NIGHTS } from './listings/calendar';

/** The house rules as a column holds them until a host declares some: the defaults, as JSON (which has no quote marks). */
const DEFAULT_HOUSE_RULES_JSON = JSON.stringify(DEFAULT_HOUSE_RULES);
/** A list of days as a column holds it until a host declares one: every day, as JSON. */
const ALL_DAYS_JSON = JSON.stringify(DEFAULT_ARRIVAL_DAYS.checkInDays);
/** How far ahead an imported event blocks nights: the latest check-in a listing may take, plus the longest stay. */
const IMPORT_HORIZON_DAYS = MAX_ADVANCE_DAYS + MAX_NIGHTS;

const { Pool, types } = pg;
type PoolClient = pg.PoolClient;

// Counts and epoch times come back as numbers, not as the strings PostgreSQL sends for 64-bit integers.
types.setTypeParser(types.builtins.INT8, value => Number(value));

/** The key of the advisory lock every transaction takes: one transaction at a time, across every server sharing the database. */
const WRITE_LOCK = 7394021;

/** A row as the database gives it: column names, with their values. */
export type Row = Record<string, unknown>;

/** What a statement that changes rows reports: how many it changed. */
export interface RunResult {
  changes: number;
}

/** A statement, run with its parameters in the order its `?` placeholders take them. */
export interface Statement {
  run(...params: unknown[]): Promise<RunResult>;
  get<T = Row>(...params: unknown[]): Promise<T | undefined>;
  all<T = Row>(...params: unknown[]): Promise<T[]>;
}

interface Scope {
  readonly owner: Database;
  readonly client: PoolClient;
  /** Set for the work under a shared lock (see `withSharedLock`): it reads and writes on that connection, but is in no transaction. */
  readonly shared?: true;
}

/** The transaction the current asynchronous work runs in, if any: work inside it reads and writes through its connection. */
const scopes = new AsyncLocalStorage<Scope>();

/** `?` placeholders become the `$1`, `$2`, … PostgreSQL takes, in the order they appear. */
function numbered(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

/**
 * The application's database: the PostgreSQL database at a connection URL, shared with every other server given the same
 * URL. Every write is committed when its statement finishes, unless it is inside `transaction`, which keeps all its writes or none.
 */
export class Database {
  constructor(private readonly pool: pg.Pool) {}

  prepare(sql: string): Statement {
    const text = numbered(sql);
    return {
      run: async (...params) => ({ changes: (await this.query(text, params)).rowCount ?? 0 }),
      get: async <T = Row>(...params: unknown[]) => (await this.query(text, params)).rows[0] as T | undefined,
      all: async <T = Row>(...params: unknown[]) => (await this.query(text, params)).rows as T[],
    };
  }

  /** Runs one or more statements without parameters. */
  async exec(sql: string): Promise<void> {
    await this.query(sql, []);
  }

  /**
   * Runs `work` in one transaction: every write it makes is kept, or none is. The transaction takes the database's write lock
   * before `work` reads anything, so when several servers share one database, a check and the writes after it cannot be
   * interleaved with another server's.
   *
   * Called while a transaction of this database is already open, `work` joins it: what it writes is kept or rolled back with that one.
   */
  async transaction<T>(work: () => Promise<T>): Promise<T> {
    const scope = scopes.getStore();
    if (scope?.owner === this && scope.shared !== true) {
      return work();
    }
    const client = await this.pool.connect();
    let broken: unknown;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [WRITE_LOCK]);
      const result = await scopes.run({ owner: this, client }, work);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        // The connection is no good any more: it is closed rather than given back to the pool.
        broken = rollbackError;
      }
      throw error;
    } finally {
      client.release(broken === undefined ? undefined : true);
    }
  }

  /**
   * Runs `work` while holding the shared advisory lock `key`, on a connection of its own and outside any transaction. Holders of
   * a key share it. A transaction that takes the same key exclusively (`pg_advisory_xact_lock`) waits until every holder has
   * finished, and the holders that come after it wait until it has committed. The lock is released however `work` finishes.
   */
  async withSharedLock<T>(key: number, work: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: unknown;
    try {
      await client.query('SELECT pg_advisory_lock_shared($1)', [key]);
      // The work reads through this connection, not the pool: a holder waiting for a pooled connection while every connection
      // waits on a write lock held behind an exclusive request for `key` would never finish.
      return await scopes.run({ owner: this, client, shared: true }, work);
    } finally {
      try {
        await client.query('SELECT pg_advisory_unlock_shared($1)', [key]);
      } catch (unlockError) {
        // The connection is no good any more: closing it releases the lock.
        broken = unlockError;
      }
      client.release(broken === undefined ? undefined : true);
    }
  }

  /** Closes every connection. */
  async close(): Promise<void> {
    await this.pool.end();
  }

  private async query(text: string, params: unknown[]) {
    const scope = scopes.getStore();
    const connection = scope?.owner === this ? scope.client : this.pool;
    // Without parameters a statement may hold several, which only the simple protocol takes.
    return connection.query(text, params.length > 0 ? params : undefined);
  }
}

/**
 * Connects to the PostgreSQL database at `databaseUrl` and makes sure its tables exist. A database that is empty is prepared
 * here; one already prepared is left as it is. The preparation runs under the write lock, so servers starting together on
 * an empty database prepare it once.
 */
export async function openDatabase(databaseUrl: string): Promise<Database> {
  const database = new Database(new Pool({ connectionString: databaseUrl, max: 10 }));
  try {
    await database.transaction(() => database.exec(SCHEMA));
  } catch (error) {
    await database.close();
    throw error;
  }
  return database;
}

const SCHEMA = `
  -- The accounts people sign in with. A traveller, a host, or both.
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    email_key TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    roles TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  -- An account closed by its owner: its email and password are cleared, its email key is a placeholder, and the row stays,
  -- because its bookings, payments and receipts still refer to it. A closed account signs in no more.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS closed_at TEXT;
  -- An account suspended by an administrator (request 66): it signs in no more, and its listings leave search. Null when it is not.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS suspended_at TEXT;
  -- What administrators did to an account, with the reason or the note they wrote: 'suspended' or 'reinstated'.
  CREATE TABLE IF NOT EXISTS account_suspensions (
    seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    action TEXT NOT NULL,
    note TEXT NOT NULL,
    by_account TEXT NOT NULL REFERENCES accounts(id),
    at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    created_at TEXT NOT NULL
  );
  -- An organisation a professional host keeps its listings in: its owner is the host who created it.
  CREATE TABLE IF NOT EXISTS organisations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    created_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, created_at);
  -- The accounts an organisation's owner brings in, each as a manager or a viewer. The owner is no member.
  CREATE TABLE IF NOT EXISTS organisation_members (
    organisation_id TEXT NOT NULL REFERENCES organisations(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    role TEXT NOT NULL,
    added_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
    PRIMARY KEY (organisation_id, account_id)
  );
  CREATE INDEX IF NOT EXISTS organisation_members_by_account ON organisation_members (account_id);
  -- The payout account a host opened with the payment provider: one per host, kept as the provider gave it. Its status
  -- changes only when the provider says so, by a webhook; status_at is the time of the last such event applied.
  CREATE TABLE IF NOT EXISTS payout_accounts (
    host_id TEXT PRIMARY KEY REFERENCES accounts(id),
    id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL,
    onboarding_url TEXT NOT NULL,
    created_at TEXT NOT NULL,
    status_at BIGINT
  );
  -- The listings a host publishes or keeps as drafts, with their prices, rules and where they are.
  CREATE TABLE IF NOT EXISTS listings (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL REFERENCES accounts(id),
    title TEXT NOT NULL,
    city TEXT NOT NULL,
    city_key TEXT,
    capacity INTEGER NOT NULL,
    nightly_price INTEGER NOT NULL,
    cleaning_fee INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    published_at TEXT,
    min_nights INTEGER NOT NULL DEFAULT 1,
    max_nights INTEGER NOT NULL DEFAULT 365,
    tourist_tax INTEGER NOT NULL DEFAULT 0,
    weekly_discount INTEGER NOT NULL DEFAULT 0,
    monthly_discount INTEGER NOT NULL DEFAULT 0,
    booking_mode TEXT NOT NULL DEFAULT 'instant',
    amenities TEXT NOT NULL DEFAULT '[]',
    house_rules TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES_JSON}',
    min_notice_days INTEGER NOT NULL DEFAULT 0,
    max_advance_days INTEGER NOT NULL DEFAULT 365,
    check_in_days TEXT NOT NULL DEFAULT '${ALL_DAYS_JSON}',
    check_out_days TEXT NOT NULL DEFAULT '${ALL_DAYS_JSON}',
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    organisation_id TEXT REFERENCES organisations(id),
    extra_from_guests INTEGER,
    extra_guest_fee INTEGER,
    last_minute_within_days INTEGER,
    last_minute_percent INTEGER,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS extra_from_guests INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS extra_guest_fee INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS last_minute_within_days INTEGER;
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS last_minute_percent INTEGER;
  -- Who suspended a suspended listing (request 65): its host ('host'), or an administrator on an upheld report ('moderation').
  -- Set with the status and cleared with it; a suspended listing from before this column reads as suspended by its host.
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS suspended_by TEXT;
  -- When an administrator verified the listing (request 70), or NULL until it is verified. A change of its city or of its location
  -- sets it back to NULL, so a verification holds only for the address that was checked.
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS verified_at TEXT;
  -- The country a listing is in (request 84): an ISO 3166-1 alpha-2 code in capitals. Every listing made before it was kept is in France.
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'FR';
  -- What an administrator did to a listing for a report (request 65), with the note they wrote: 'suspended' or 'reinstated'.
  CREATE TABLE IF NOT EXISTS listing_moderation (
    seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id),
    action TEXT NOT NULL,
    note TEXT NOT NULL,
    by_account TEXT NOT NULL REFERENCES accounts(id),
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS listings_by_location ON listings (latitude, longitude);
  CREATE INDEX IF NOT EXISTS listings_by_organisation ON listings (organisation_id);
  CREATE TABLE IF NOT EXISTS blocked_nights (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    night TEXT NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
  -- The outside calendars a listing imports (request 96), in the order given (position), with when each was last fetched and
  -- last fetched successfully (NULL until then).
  CREATE TABLE IF NOT EXISTS imported_calendars (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    url TEXT NOT NULL,
    position INTEGER NOT NULL,
    last_attempt_at TEXT,
    last_sync_at TEXT,
    PRIMARY KEY (listing_id, url)
  );
  -- The events an imported calendar held at its last successful fetch: first_night up to, not including, end_night. They are
  -- kept as the calendar gave them; which of their nights block is read at the time asked (see imported_nights_now). Removing
  -- the calendar removes its events.
  CREATE TABLE IF NOT EXISTS imported_events (
    listing_id TEXT NOT NULL,
    url TEXT NOT NULL,
    uid TEXT NOT NULL,
    first_night TEXT NOT NULL,
    end_night TEXT NOT NULL,
    FOREIGN KEY (listing_id, url) REFERENCES imported_calendars (listing_id, url) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS imported_events_by_listing ON imported_events (listing_id, url);
  -- The nights a live booking (confirmed, or a request still waiting) kept at the last sweep (request 97). An imported event blocks
  -- none of them: a booking that leaves frees its nights at once, and an event blocks them again at the next sweep, which rebuilds
  -- this table (see CalendarConflicts.refresh).
  CREATE TABLE IF NOT EXISTS imported_exclusions (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    night TEXT NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
  -- A quote: the price of a stay as it was given, valid until valid_until.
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
    valid_until TEXT NOT NULL,
    house_rules TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES_JSON}',
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS promotion_code TEXT;
  -- The price of each night of the stay, as JSON, in date order. A quote made before this column existed has none.
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS nightly_prices TEXT NOT NULL DEFAULT '[]';
  -- A promotion code a host gives on a listing: a percentage off the nights of a quote that asks with it, for uses uses.
  -- used counts the bookings made from quotes that applied it; a use is never given back, not even by a cancellation.
  CREATE TABLE IF NOT EXISTS promotion_codes (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id),
    code TEXT NOT NULL,
    percent INTEGER NOT NULL,
    uses INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
    UNIQUE (listing_id, code)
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
    expires_at TEXT,
    cancelled_by TEXT,
    cancelled_at TEXT,
    refundable INTEGER,
    payment_due_at TEXT,
    house_rules TEXT NOT NULL DEFAULT '${DEFAULT_HOUSE_RULES_JSON}',
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
    UNIQUE (traveller_id, idempotency_key)
  );
  -- The price of each night of the booking's stay, as JSON, in date order: its quote's, or the new stay's after a change of dates.
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS nightly_prices TEXT NOT NULL DEFAULT '[]';
  CREATE TABLE IF NOT EXISTS booked_nights (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    night TEXT NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    PRIMARY KEY (listing_id, night)
  );
  CREATE TABLE IF NOT EXISTS booking_history (
    seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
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
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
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
  -- The notice to the traveller of a booking the platform cancelled (request 66), written with the cancellation. It is kept
  -- until the notification service accepts it.
  CREATE TABLE IF NOT EXISTS cancellation_notices (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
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
    expires_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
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
    created_at TEXT NOT NULL,
    action_url TEXT,
    settled_at TEXT,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS payments_by_booking ON payments (booking_id);
  -- When the provider's \`payment.failed\` webhook failed the payment (request 99), as OpenStay's time at which it was applied. NULL for
  -- a payment that did not fail by that webhook, and for one that failed before this column was kept.
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS failed_at TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS payments_one_live_per_booking ON payments (booking_id)
    WHERE status IN ('opening', 'pending', 'requires_action', 'succeeded', 'declared');
  -- The proof a booking's traveller sent of a bank transfer, kept as it was sent (content), at most one per booking. \`decision\`
  -- is NULL until the host side decides it: 'confirmed' (the booking's payment was then declared) or 'contested', with its
  -- reason. Whether an undecided proof reads unconfirmed is read from \`sent_at\`, never stored.
  CREATE TABLE IF NOT EXISTS transfer_proofs (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
    traveller_id TEXT NOT NULL REFERENCES accounts(id),
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    content BYTEA NOT NULL,
    sent_at TEXT NOT NULL,
    decision TEXT,
    decided_by TEXT REFERENCES accounts(id),
    decided_at TEXT,
    reason TEXT
  );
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
    created_at TEXT NOT NULL,
    settled_at TEXT,
    reason TEXT,
    by_account TEXT REFERENCES accounts(id),
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS refunds_by_payment ON refunds (payment_id);
  CREATE INDEX IF NOT EXISTS refunds_by_booking ON refunds (booking_id, created_at);
  -- A payout of a paid booking to its host's enabled account at the provider, with the booking as its reference. Its status is
  -- opening (asked, not yet answered with its id), pending (under way at the provider), paid (the provider said so) or failed
  -- (the provider said it failed, so the booking is owed again). A booking has at most one live payout (opening, pending or paid).
  -- A payout the provider makes to a host: one of one booking (its reference is that booking's id), or of several bookings paid
  -- together on a weekly schedule (its reference is the payout's own id). The reference is what the provider was given and what
  -- it reports back. weekly_on is the UTC day a weekly payout was opened on: a host has at most one weekly payout a day in each currency. booking_id
  -- is the booking of a payout made before a payout could pay several bookings; it is kept, unused, and its bookings are copied below.
  CREATE TABLE IF NOT EXISTS payouts (
    id TEXT PRIMARY KEY,
    booking_id TEXT REFERENCES bookings(id),
    host_id TEXT NOT NULL REFERENCES accounts(id),
    account_id TEXT NOT NULL REFERENCES payout_accounts(id),
    reference TEXT,
    provider_id TEXT UNIQUE,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    settled_at TEXT,
    weekly_on TEXT,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  ALTER TABLE payouts ALTER COLUMN booking_id DROP NOT NULL;
  ALTER TABLE payouts ADD COLUMN IF NOT EXISTS reference TEXT;
  ALTER TABLE payouts ADD COLUMN IF NOT EXISTS weekly_on TEXT;
  UPDATE payouts SET reference = booking_id WHERE reference IS NULL;
  ALTER TABLE payouts ALTER COLUMN reference SET NOT NULL;
  DROP INDEX IF EXISTS payouts_one_live_per_booking;
  CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, created_at);
  -- The bookings a payout pays, each with its share of the payout's amount in cents. live is whether the payout still counts for the
  -- booking: it does unless the provider said it failed. A booking has at most one live payout.
  CREATE TABLE IF NOT EXISTS payout_bookings (
    payout_id TEXT NOT NULL REFERENCES payouts(id),
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    amount INTEGER NOT NULL,
    live BOOLEAN NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
    PRIMARY KEY (payout_id, booking_id)
  );
  INSERT INTO payout_bookings (payout_id, booking_id, amount, live)
    SELECT id, booking_id, amount, status IN ('opening', 'pending', 'paid') FROM payouts WHERE booking_id IS NOT NULL
    ON CONFLICT DO NOTHING;
  CREATE UNIQUE INDEX IF NOT EXISTS payout_bookings_one_live_per_booking ON payout_bookings (booking_id) WHERE live;
  CREATE INDEX IF NOT EXISTS payout_bookings_by_booking ON payout_bookings (booking_id);
  -- How a host is paid: daily (each booking on its own, the default while a host has none), or weekly on a weekday, in UTC.
  -- weekday is null for a daily schedule.
  CREATE TABLE IF NOT EXISTS payout_schedules (
    host_id TEXT PRIMARY KEY REFERENCES accounts(id),
    schedule TEXT NOT NULL,
    weekday TEXT
  );
  -- The bank details a host is paid on directly, one per host: its IBAN (kept upper-case, without spaces) and the name of its holder.
  -- changed_at is when the IBAN took its current value; setting the same IBAN again keeps it.
  CREATE TABLE IF NOT EXISTS host_bank_details (
    host_id TEXT PRIMARY KEY REFERENCES accounts(id),
    iban TEXT NOT NULL,
    holder TEXT NOT NULL,
    changed_at TEXT NOT NULL
  );
  -- The trader information of a professional host (request 78): one per host, set and replaced by it, cleared to make it private again.
  -- A host with no row is private. Its listings show it, as it stands, to anyone who can see them.
  CREATE TABLE IF NOT EXISTS host_trader_info (
    host_id TEXT PRIMARY KEY REFERENCES accounts(id),
    legal_name TEXT NOT NULL,
    registration_number TEXT NOT NULL,
    address TEXT NOT NULL
  );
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
    settled_at TEXT,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS disputes_by_payment ON disputes (payment_id);
  -- The receipt of each payment or refund that succeeded, numbered from 1 across OpenStay. A number is given under the write
  -- lock, in the transaction that records the success, so there is no gap and no number twice. source is the payment's or the
  -- refund's id, kept once, so a success is receipted once.
  CREATE TABLE IF NOT EXISTS receipts (
    number INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    source TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    amount INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS receipts_by_booking ON receipts (booking_id);
  -- The conversation a traveller has with the host of a listing: one per traveller and listing. booking_id is the booking the
  -- conversation is about, NULL until one is named, and it is replaced when another is named.
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id),
    traveller_id TEXT NOT NULL REFERENCES accounts(id),
    booking_id TEXT REFERENCES bookings(id),
    created_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
    UNIQUE (listing_id, traveller_id)
  );
  -- A message of a conversation, in the order it was sent (seq).
  CREATE TABLE IF NOT EXISTS conversation_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id),
    sender_id TEXT NOT NULL REFERENCES accounts(id),
    text TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS conversation_messages_by_conversation ON conversation_messages (conversation_id, seq);
  -- The read mark of one account in a conversation: every message of it up to \`read_through\` (its seq) is read for that account
  -- and for nobody else. A message with a higher seq, or none yet, is unread for the account unless the account sent it.
  CREATE TABLE IF NOT EXISTS conversation_reads (
    conversation_id TEXT NOT NULL REFERENCES conversations(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    read_through BIGINT NOT NULL,
    PRIMARY KEY (conversation_id, account_id)
  );
  -- A file uploaded to a conversation, kept as it was sent (content). Until a message of the conversation carries it (message_id,
  -- and its place in that message: position), only its uploader downloads it; once attached, its readers do.
  CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id),
    uploader_id TEXT NOT NULL REFERENCES accounts(id),
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    size INTEGER NOT NULL,
    content BYTEA NOT NULL,
    created_at TEXT NOT NULL,
    message_id TEXT REFERENCES conversation_messages(id),
    position INTEGER,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS attachments_by_message ON attachments (message_id);
  -- The notice to an account that a new message of a conversation is waiting, written with the message. An account is sent one
  -- per conversation per window, so its latest notice (created_at) says when the next one may be sent. Kept until accepted.
  CREATE TABLE IF NOT EXISTS message_notices (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    created_at TEXT NOT NULL,
    accepted_at TEXT
  );
  CREATE INDEX IF NOT EXISTS message_notices_by_account ON message_notices (conversation_id, account_id, created_at);
  -- The notice kinds an account turned on or off (request 75). A kind with no row is on; a row says whether it is.
  CREATE TABLE IF NOT EXISTS notice_preferences (
    account_id TEXT NOT NULL REFERENCES accounts(id),
    kind TEXT NOT NULL,
    enabled BOOLEAN NOT NULL,
    PRIMARY KEY (account_id, kind)
  );
  -- A report of a message by an account on the other side of its conversation: one per account and message. The reporter no
  -- longer sees the message; everyone else does. The report stays open (closed_at NULL) until an administrator closes it.
  CREATE TABLE IF NOT EXISTS message_reports (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES conversation_messages(id),
    reporter_id TEXT NOT NULL REFERENCES accounts(id),
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    closed_at TEXT,
    UNIQUE (message_id, reporter_id)
  );
  -- How an administrator closed a message report (request 64): dismissed or upheld, with the note they wrote, and who closed it.
  ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS outcome TEXT CHECK (outcome IN ('dismissed', 'upheld'));
  ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS note TEXT;
  ALTER TABLE message_reports ADD COLUMN IF NOT EXISTS closed_by TEXT REFERENCES accounts(id);

  -- The review a traveller writes of a stay that took place: one per booking, never changed. It is published, and read by everyone
  -- who sees its listing, from the day its window closes (see \`Reviews\`); until then only its author reads it.
  CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
    author_id TEXT NOT NULL REFERENCES accounts(id),
    cleanliness INTEGER NOT NULL,
    accuracy INTEGER NOT NULL,
    communication INTEGER NOT NULL,
    comment TEXT NOT NULL,
    created_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  -- The review a host, or a manager of the listing's organisation, writes of the traveller of a stay: one per stay, never changed.
  CREATE TABLE IF NOT EXISTS guest_reviews (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
    author_id TEXT NOT NULL REFERENCES accounts(id),
    rating INTEGER NOT NULL,
    comment TEXT NOT NULL,
    created_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  -- The one reply the host, or a manager of the listing's organisation, writes to a traveller's review: at most one per review, never changed.
  CREATE TABLE IF NOT EXISTS review_replies (
    id TEXT PRIMARY KEY,
    review_id TEXT NOT NULL UNIQUE REFERENCES reviews(id),
    author_id TEXT NOT NULL REFERENCES accounts(id),
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  -- A report by an account other than the author of a published review, or a listing the account may see but does not host or
  -- belong to. kind names what is reported ('review': a review of a stay or of a guest, by its id; 'listing': a listing, by its id);
  -- the report stays open (closed_at NULL) until an administrator closes it. details is the reporter's own words, when given.
  -- An account has at most one open report of a target: once it is closed, the account may report the target again.
  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL REFERENCES accounts(id),
    reason TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL,
    closed_at TEXT
  );
  -- A database prepared before the open-only rule still holds the one-report-ever constraint, which is dropped here.
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS details TEXT;
  ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_kind_target_id_reporter_id_key;
  CREATE UNIQUE INDEX IF NOT EXISTS reports_open_once ON reports (kind, target_id, reporter_id) WHERE closed_at IS NULL;
  -- How an administrator closed the report (request 64): dismissed or upheld, the note they wrote, and who closed it.
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS outcome TEXT CHECK (outcome IN ('dismissed', 'upheld'));
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS note TEXT;
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS closed_by TEXT REFERENCES accounts(id);

  -- The nights a traveller cannot book: the host has blocked them, a confirmed booking has taken them, or a request
  -- still waiting for the host holds them until its time passes. Each of these functions takes OpenStay's time (the text
  -- the timestamp columns hold, as \`$1\`), so every read of them is at the time it is asked for, not the database's.
  -- The views they replace are dropped first, as a database prepared before them still holds those.
  DROP VIEW IF EXISTS unavailable_nights;
  DROP VIEW IF EXISTS held_nights_now;
  DROP VIEW IF EXISTS taken_nights;
  DROP VIEW IF EXISTS live_confirmed;
  -- The confirmed bookings that still hold their nights. One whose payment is overdue keeps them until the sweep stores its
  -- lapse (see lapseUnpaid), which gives them back. The time it takes is the one its callers read the other nights at.
  CREATE OR REPLACE FUNCTION live_confirmed(TEXT) RETURNS TABLE (id TEXT) LANGUAGE sql STABLE AS $$
    SELECT b.id FROM bookings b WHERE b.status = 'confirmed';
  $$;
  -- The nights taken for everyone: those blocked or booked (taken_nights), and those a hold keeps until its time passes
  -- (held_nights_now). unavailable_nights is both, which is what a calendar and a search read. A quote or a booking reads
  -- taken_nights and the holds of others, so the holder of a hold can still book its nights.
  CREATE OR REPLACE FUNCTION held_nights_now(TEXT) RETURNS TABLE (listing_id TEXT, night TEXT, traveller_id TEXT) LANGUAGE sql STABLE AS $$
    SELECT n.listing_id, n.night, h.traveller_id FROM held_nights n JOIN holds h ON h.id = n.hold_id
     WHERE h.expires_at > $1;
  $$;
  -- The nights an imported event blocks (request 96): its nights from today (the date of OpenStay's time) on, up to the last night
  -- a stay could take (${IMPORT_HORIZON_DAYS} days ahead), but none a hold has, nor one a booking (confirmed, or a request still
  -- waiting) keeps: those stay theirs. A booking that is no longer live frees its nights at once, but they are blocked again only
  -- at the next sweep, which rebuilds imported_exclusions with the nights the live bookings then keep (request 97).
  CREATE OR REPLACE FUNCTION imported_nights_now(TEXT) RETURNS TABLE (listing_id TEXT, night TEXT) LANGUAGE sql STABLE AS $$
    SELECT DISTINCT e.listing_id, to_char(d, 'YYYY-MM-DD') AS night
      FROM imported_events e,
           generate_series(
             GREATEST(e.first_night::date, left($1, 10)::date),
             LEAST(e.end_night::date, left($1, 10)::date + ${IMPORT_HORIZON_DAYS}) - 1,
             interval '1 day'
           ) d
     WHERE NOT EXISTS (
             SELECT 1 FROM held_nights_now($1) h WHERE h.listing_id = e.listing_id AND h.night = to_char(d, 'YYYY-MM-DD'))
       AND NOT EXISTS (
             SELECT 1 FROM imported_exclusions x WHERE x.listing_id = e.listing_id AND x.night = to_char(d, 'YYYY-MM-DD'))
       AND NOT EXISTS (
             SELECT 1 FROM booked_nights b JOIN bookings k ON k.id = b.booking_id
              WHERE b.listing_id = e.listing_id AND b.night = to_char(d, 'YYYY-MM-DD')
                AND (k.id IN (SELECT live.id FROM live_confirmed($1) live) OR (k.status = 'requested' AND k.expires_at > $1)));
  $$;
  CREATE OR REPLACE FUNCTION taken_nights(TEXT) RETURNS TABLE (listing_id TEXT, night TEXT) LANGUAGE sql STABLE AS $$
    SELECT blocked_nights.listing_id, blocked_nights.night FROM blocked_nights
    UNION
    SELECT i.listing_id, i.night FROM imported_nights_now($1) i
    UNION
    SELECT b.listing_id, b.night FROM booked_nights b JOIN bookings k ON k.id = b.booking_id
     WHERE k.id IN (SELECT live.id FROM live_confirmed($1) live)
        OR (k.status = 'requested' AND k.expires_at > $1);
  $$;
  CREATE OR REPLACE FUNCTION unavailable_nights(TEXT) RETURNS TABLE (listing_id TEXT, night TEXT) LANGUAGE sql STABLE AS $$
    SELECT t.listing_id, t.night FROM taken_nights($1) t
    UNION
    SELECT h.listing_id, h.night FROM held_nights_now($1) h;
  $$;

  -- The audit log (request 67): an entry for every administrator decision, written in the transaction that takes it. An entry
  -- names what the decision is about by subject_id, which is kept as it was, whatever that subject later becomes. It is never
  -- changed or removed: the triggers below refuse an update, a delete or a truncate.
  CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    admin_id TEXT NOT NULL REFERENCES accounts(id),
    action TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    note TEXT,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS audit_log_by_subject ON audit_log (subject_id, at, seq);
  -- The decisions taken before the audit log existed are written into it once, when the database is first prepared with it. The
  -- marker row says it was done: the log's own decisions are in the tables below too (account_suspensions, listing_moderation),
  -- so copying them again on every preparation would write each of them twice. A report closed together with others on its
  -- subject is one decision, as it was taken.
  CREATE TABLE IF NOT EXISTS audit_backfilled (done BOOLEAN PRIMARY KEY DEFAULT TRUE);
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM audit_backfilled) THEN
      INSERT INTO audit_log (id, at, admin_id, action, subject_id, note)
        SELECT 'account-suspensions-' || seq, at, by_account,
               CASE action WHEN 'suspended' THEN 'account-suspended' ELSE 'account-reinstated' END, account_id, note
          FROM account_suspensions;
      INSERT INTO audit_log (id, at, admin_id, action, subject_id, note)
        SELECT 'listing-moderation-' || seq, at, by_account, 'listing-reinstated', listing_id, note
          FROM listing_moderation WHERE action = 'reinstated';
      INSERT INTO audit_log (id, at, admin_id, action, subject_id, note)
        SELECT 'report-' || kind || '-' || subject_id || '-' || closed_at, closed_at, closed_by,
               'report-' || outcome, subject_id, note
          FROM (
            SELECT 'message' AS kind, message_id AS subject_id, closed_at, closed_by, outcome, note FROM message_reports
            UNION ALL
            SELECT kind, target_id AS subject_id, closed_at, closed_by, outcome, note FROM reports
          ) closed
         WHERE closed_at IS NOT NULL AND closed_by IS NOT NULL AND outcome IS NOT NULL
         GROUP BY kind, subject_id, closed_at, closed_by, outcome, note;
      INSERT INTO audit_backfilled DEFAULT VALUES;
    END IF;
  END;
  $$;
  CREATE OR REPLACE FUNCTION audit_log_kept() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    RAISE EXCEPTION 'the audit log is never changed or removed';
  END;
  $$;
  DROP TRIGGER IF EXISTS audit_log_no_change ON audit_log;
  CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_kept();
  DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log;
  CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION audit_log_kept();

  -- A flag an account gets for a warning sign (request 68): many cancellations as a traveller, or the same first message to many
  -- hosts. At most one flag of each kind per account per day, the day being the UTC day of its time (day), so a flag is written once.
  CREATE TABLE IF NOT EXISTS account_flags (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    kind TEXT NOT NULL,
    at TEXT NOT NULL,
    day TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
    UNIQUE (account_id, kind, day)
  );
  CREATE INDEX IF NOT EXISTS account_flags_by_at ON account_flags (at, seq);

  -- A claim on a stay that took place (request 71): opened by its traveller ('traveller') or its host side ('host'), answered once by the
  -- other side, and decided once by an administrator. status is 'open', 'answered' or 'decided'. A booking has at most one claim that is
  -- open or answered, which the index below keeps whatever the servers sharing the database do.
  CREATE TABLE IF NOT EXISTS booking_claims (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    opened_by TEXT NOT NULL,
    opener_id TEXT NOT NULL REFERENCES accounts(id),
    amount INTEGER NOT NULL,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL,
    answer_text TEXT,
    answer_by TEXT REFERENCES accounts(id),
    answer_at TEXT,
    decision_outcome TEXT,
    decision_note TEXT,
    decision_at TEXT,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS booking_claims_by_booking ON booking_claims (booking_id, seq);
  CREATE INDEX IF NOT EXISTS booking_claims_by_status ON booking_claims (status, created_at, seq);
  CREATE UNIQUE INDEX IF NOT EXISTS booking_claims_one_live ON booking_claims (booking_id) WHERE status IN ('open', 'answered');
  -- The amount a decision says is owed to the traveller, in cents: set only for a claim the traveller opened and decided for the
  -- traveller (the amount given, or the claim's own). What the refund of it moves is kept on the refund, not here (request 72).
  ALTER TABLE booking_claims ADD COLUMN IF NOT EXISTS decision_amount INTEGER;
  -- The claim a refund pays, for a refund a claim's decision makes (request 72); NULL for every other refund.
  ALTER TABLE refunds ADD COLUMN IF NOT EXISTS claim_id TEXT REFERENCES booking_claims(id);
  CREATE INDEX IF NOT EXISTS refunds_by_claim ON refunds (claim_id);

  -- A support ticket (request 74): opened by an account with a subject, its first message being its text. status is 'open', 'answered' or
  -- 'closed', set by whoever wrote last: an administrator's message answers it, its account's message reopens it.
  CREATE TABLE IF NOT EXISTS support_tickets (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    subject TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS support_tickets_by_account ON support_tickets (account_id, created_at, seq);
  CREATE INDEX IF NOT EXISTS support_tickets_by_status ON support_tickets (status, created_at, seq);
  -- A message of a ticket, in the order it was written (seq).
  CREATE TABLE IF NOT EXISTS support_messages (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES support_tickets(id),
    author_id TEXT NOT NULL REFERENCES accounts(id),
    text TEXT NOT NULL,
    at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS support_messages_by_ticket ON support_messages (ticket_id, seq);

  -- When an account's email was verified (request 76). Null until a right code is given, and again after the email changes.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_verified_at TEXT;
  -- The code an account was last sent to verify its email (request 76): one per account, replaced when another is asked for.
  -- It is spent when wrong reaches five, and gone once the right code verifies the email or the email changes.
  CREATE TABLE IF NOT EXISTS email_codes (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id),
    code TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    wrong INTEGER NOT NULL DEFAULT 0
  );
  -- The notice carrying a verification code, written with the code. It is kept until the notification service accepts it.
  CREATE TABLE IF NOT EXISTS email_verification_notices (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    email TEXT NOT NULL,
    code TEXT NOT NULL,
    created_at TEXT NOT NULL,
    accepted_at TEXT
  );
  -- Two-factor sign-in (request 77). The secret an account's authenticator app holds, in base32: asked for, it waits until the
  -- account confirms it, and it is kept while two-factor sign-in is on. Null when there is none; cleared when it is turned off.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS two_factor_secret TEXT;
  -- When two-factor sign-in was confirmed, or NULL while it is off.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS two_factor_enabled_at TEXT;
  -- The step (30 seconds, from the Unix epoch) of the last code accepted for the account, or NULL before any. A code of this step
  -- or an earlier one is refused.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS two_factor_step BIGINT;
  -- The recovery codes confirming two-factor sign-in gave, kept as hashes: used_at is when one was spent. Turning it off deletes them.
  CREATE TABLE IF NOT EXISTS two_factor_recovery_codes (
    account_id TEXT NOT NULL REFERENCES accounts(id),
    code_hash TEXT NOT NULL,
    used_at TEXT,
    PRIMARY KEY (account_id, code_hash)
  );
  -- The registration number a city asks of its short-term lets (request 79), by the city's key: whether its listings must show one,
  -- and the pattern it must match as a whole. A city with no row requires none.
  CREATE TABLE IF NOT EXISTS city_registration_rules (
    city_key TEXT PRIMARY KEY,
    required BOOLEAN NOT NULL,
    pattern TEXT
  );
  -- The registration number of a listing, as its host or a manager gave it; NULL until it is given.
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS registration_number TEXT;
  -- A donation (request 80), given by an account in cents, kept once the provider answered its payment (provider_id, pay_url).
  -- status is 'pending', 'paid' or 'failed'; fee and settled_at are set once it is paid. It is never a booking's payment.
  CREATE TABLE IF NOT EXISTS donations (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    booking_id TEXT REFERENCES bookings(id),
    amount INTEGER NOT NULL,
    is_public BOOLEAN NOT NULL,
    name TEXT,
    status TEXT NOT NULL,
    provider_id TEXT NOT NULL UNIQUE,
    pay_url TEXT NOT NULL,
    fee INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    settled_at TEXT,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  CREATE INDEX IF NOT EXISTS donations_by_account ON donations (account_id, seq);
  -- What running OpenStay cost in a month (request 82), in cents, as an administrator entered it: everything but the provider's fees.
  -- A month with no row reads 0, and entering it again replaces the amount.
  CREATE TABLE IF NOT EXISTS running_costs (
    month TEXT PRIMARY KEY,
    amount INTEGER NOT NULL
  );
  -- When OpenStay learned that a booking's payment succeeded (request 82), by its own clock. settled_at keeps the time the provider's
  -- webhook gives; a payment succeeded before this column existed has none, and reads its settled_at instead.
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS learned_at TEXT;
  -- A listing's description (request 85), empty until written, and the language its own title and description are in: 'en' until
  -- its host makes another one the default. Every listing made before this was kept is 'en'.
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS default_language TEXT NOT NULL DEFAULT 'en';
  -- A listing's title and description in a language other than its default (request 85), one row per language a text is written in.
  -- The default language's text is the listing's own title and description, so it has no row here.
  CREATE TABLE IF NOT EXISTS listing_translations (
    listing_id TEXT NOT NULL REFERENCES listings(id),
    language TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    PRIMARY KEY (listing_id, language)
  );
  -- The language an account reads its notices in (request 86): a tag as request 85 writes them, 'en' until the account sets another.
  -- Every account made before this was kept is 'en'.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en';
  -- The language of each notice, as its account's language was when the notice arose (request 86): a resend keeps it. Every notice
  -- kept before this was kept in 'en'.
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en';
  ALTER TABLE cancellation_notices ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en';
  ALTER TABLE email_verification_notices ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en';
  ALTER TABLE message_notices ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en';
  -- The currency of a listing's amounts (request 87): one of EUR, GBP, CHF, JPY. EUR until its host sets another; every listing made
  -- before this was kept is in euros. A quote, a booking, its conditions, a payment, a refund, a payout, a dispute, a claim and a
  -- receipt are in the currency of the listing they come from, and keep it: the same column, as it was when the row was made.
  ALTER TABLE listings ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE booking_conditions ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE payments ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE refunds ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE payouts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE disputes ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE booking_claims ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE receipts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  -- The rates an administrator sets (request 88): how much of a currency one euro buys, in millionths, as a whole number. A currency
  -- with no row has no rate; setting the rates replaces all of them. Euros have no row: their rate is always 1.
  -- The countries where the card fee is passed on to the traveller (request 90), set by an administrator; the list is replaced as a whole.
  CREATE TABLE IF NOT EXISTS fee_pass_through_countries (
    country TEXT PRIMARY KEY
  );
  CREATE TABLE IF NOT EXISTS currency_rates (
    currency TEXT PRIMARY KEY,
    millionths BIGINT NOT NULL
  );
  -- The tourist tax a city's administrator sets (request 91), by the city's key: a per-guest-night amount, or a percent of each night's
  -- price per guest with a cap per guest and night. children_under is the age children are exempt under, NULL when nobody is. A city with
  -- no row has no rule, and its listings keep their hosts' own figures. A city has one rule per from_date (request 92): the first night
  -- the rule taxes, as YYYY-MM-DD. A night is taxed by the rule with the latest from_date on or before it.
  CREATE TABLE IF NOT EXISTS city_tourist_tax_rules (
    city_key TEXT NOT NULL,
    from_date TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('per-guest-night', 'percent')),
    amount INTEGER,
    percent INTEGER,
    cap_per_guest_night INTEGER,
    children_under INTEGER,
    PRIMARY KEY (city_key, from_date)
  );
  -- A database prepared before rules were dated (request 92) has one rule per city, keyed by the city alone. Each such rule applies from
  -- the day it was set, as its audit entry says; the rows are then keyed by city and date.
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'city_tourist_tax_rules' AND column_name = 'from_date'
    ) THEN
      ALTER TABLE city_tourist_tax_rules ADD COLUMN from_date TEXT;
      UPDATE city_tourist_tax_rules SET from_date = COALESCE(
        (SELECT substr(audit_log.at, 1, 10) FROM audit_log
          WHERE audit_log.action = 'city-tourist-tax-set' AND audit_log.subject_id = city_tourist_tax_rules.city_key
          ORDER BY audit_log.at DESC, audit_log.seq DESC LIMIT 1),
        to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'));
      ALTER TABLE city_tourist_tax_rules ALTER COLUMN from_date SET NOT NULL;
      ALTER TABLE city_tourist_tax_rules DROP CONSTRAINT city_tourist_tax_rules_pkey;
      ALTER TABLE city_tourist_tax_rules ADD PRIMARY KEY (city_key, from_date);
    END IF;
  END;
  $$;
  -- The children of a quote and of its booking (request 91): how many of its guests are younger than the age the city exempts; 0 when none.
  ALTER TABLE quotes ADD COLUMN IF NOT EXISTS children INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS children INTEGER NOT NULL DEFAULT 0;
  -- The night cap of a city (request 93): the most nights a listing of the city may take in a calendar year, or NULL when the cap was lifted.
  CREATE TABLE IF NOT EXISTS city_night_caps (
    city_key TEXT PRIMARY KEY,
    nights INTEGER
  );
  -- The secret calendar address of each listing (request 95): whoever knows the secret reads the listing's calendar. It is made with
  -- the listing, and replaced by its host or a manager; a replaced secret belongs to no listing. Reads never store it.
  CREATE TABLE IF NOT EXISTS calendar_links (
    listing_id TEXT PRIMARY KEY REFERENCES listings(id),
    secret TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );
  -- A listing made before its calendar address was kept gets one here, once: 64 hex digits from two random UUIDs.
  INSERT INTO calendar_links (listing_id, secret, created_at)
    SELECT l.id, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), l.created_at
      FROM listings l
     WHERE NOT EXISTS (SELECT 1 FROM calendar_links c WHERE c.listing_id = l.id);
  -- A conflict (request 97): an imported event that shares a night with a confirmed booking of its listing. The sweep that first saw
  -- it records it, once per calendar address, UID and booking, ever, with the one notice of it: noticed says whether a notice was
  -- kept (a notification service was configured then), and the notice is kept until the service accepts it. Which conflicts are
  -- listed is read at the time asked (see CalendarConflicts.of). The row's own id is the notice's id.
  CREATE TABLE IF NOT EXISTS calendar_conflicts (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL REFERENCES listings(id),
    url TEXT NOT NULL,
    uid TEXT NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings(id),
    host_id TEXT NOT NULL REFERENCES accounts(id),
    first_night TEXT NOT NULL,
    end_night TEXT NOT NULL,
    lang TEXT NOT NULL,
    noticed BOOLEAN NOT NULL,
    created_at TEXT NOT NULL,
    accepted_at TEXT,
    UNIQUE (listing_id, url, uid, booking_id)
  );
  -- The versions of OpenStay's terms (request 98): published once by an administrator, never changed. The one published last (the
  -- highest seq) is the current one.
  CREATE TABLE IF NOT EXISTS terms_versions (
    version TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    published_at TEXT NOT NULL,
    seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE
  );
  -- The version an account accepted last (request 98), or NULL until it accepts one.
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS terms_accepted TEXT;
  -- The version a booking's traveller had accepted when booking (request 98), or NULL for a booking made while no version existed.
  -- A booking keeps it whatever is published afterwards.
  ALTER TABLE bookings ADD COLUMN IF NOT EXISTS terms_version TEXT;
  -- The pause of every payout (request 100): one row while an administrator has paused the payouts, none while they run. Its
  -- reason is the one the administrator gave, and since is when the pause was answered.
  CREATE TABLE IF NOT EXISTS payout_pauses (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    since TEXT NOT NULL,
    reason TEXT NOT NULL,
    admin_id TEXT NOT NULL
  );
`;
