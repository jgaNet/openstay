import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, PoolClient, types } from 'pg';
import { DAYS_OF_WEEK } from './listings/arrival-days';
import { DEFAULT_HOUSE_RULES } from './listings/house-rules';

/** A row as the driver gives it: each column by its name. */
export type Row = Record<string, unknown>;

/**
 * The advisory lock every write takes, in one transaction at a time, across every server on the database. A transaction
 * checks what it reads and writes under it, so no other server can change that between its check and its write.
 */
const WRITE_LOCK = 7340040;

/** The statements that make the schema. Every table has a `seq`, the order its rows were inserted in. */
const SCHEMA = `
    -- The UTF-8 collation makes lower() fold letters outside ASCII, whatever the database's own locale is.
    CREATE OR REPLACE FUNCTION fold_case(value TEXT) RETURNS TEXT LANGUAGE SQL IMMUTABLE AS $$
      SELECT lower(normalize(value, NFC) COLLATE "C.utf8")
    $$;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      roles TEXT NOT NULL,
      created_at TEXT NOT NULL,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE UNIQUE INDEX IF NOT EXISTS accounts_by_email ON accounts (lower(email));
    -- An account closed by its own owner: its password is gone and its email is replaced by a placeholder that no sign-up
    -- can use, so no lookup finds it and its email is free. Its bookings and their money stay, as they were.
    ALTER TABLE accounts ADD COLUMN IF NOT EXISTS closed_at TEXT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id),
      created_at TEXT NOT NULL
    );
    -- An organisation a host runs listings through. A listing belongs to one at most, set when it is moved into it.
    CREATE TABLE IF NOT EXISTS organisations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES accounts(id),
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, created_at);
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
      max_nights INTEGER NOT NULL DEFAULT 365,
      tourist_tax INTEGER NOT NULL DEFAULT 0,
      booking_mode TEXT NOT NULL DEFAULT 'instant',
      amenities TEXT NOT NULL DEFAULT '[]',
      house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}',
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      weekly_discount_percent INTEGER NOT NULL DEFAULT 0,
      monthly_discount_percent INTEGER NOT NULL DEFAULT 0,
      extra_guests_from INTEGER,
      extra_guest_fee INTEGER,
      last_minute_within_days INTEGER,
      last_minute_percent INTEGER,
      min_notice_days INTEGER NOT NULL DEFAULT 0,
      max_advance_days INTEGER NOT NULL DEFAULT 365,
      check_in_days TEXT NOT NULL DEFAULT '${JSON.stringify(DAYS_OF_WEEK)}',
      check_out_days TEXT NOT NULL DEFAULT '${JSON.stringify(DAYS_OF_WEEK)}',
      organisation_id TEXT REFERENCES organisations(id),
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, created_at);
    -- A collaborator of an organisation: a manager may do on its listings what their host may, a viewer only reads them.
    -- The owner is no row here. A member is added once; adding it again changes its role.
    CREATE TABLE IF NOT EXISTS organisation_members (
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      account_id TEXT NOT NULL REFERENCES accounts(id),
      role TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
      added_at TEXT NOT NULL,
      seq INTEGER GENERATED ALWAYS AS IDENTITY,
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
      valid_until TEXT NOT NULL,
      house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}',
      code TEXT,
      nightly_prices TEXT,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    -- A quote made before its nights' prices were kept has none: they were never recorded.
    ALTER TABLE quotes ADD COLUMN IF NOT EXISTS nightly_prices TEXT;
    -- A promotion code a host gives on a listing: 4 to 20 letters and digits, kept in capitals, unique on the listing, with a
    -- percentage of the nights and the number of bookings it may be used for. A booking made from a quote that applied it
    -- takes one use, and keeps it whatever its status.
    CREATE TABLE IF NOT EXISTS promotion_codes (
      id TEXT PRIMARY KEY,
      listing_id TEXT NOT NULL REFERENCES listings(id),
      code TEXT NOT NULL,
      percent INTEGER NOT NULL,
      uses INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      seq INTEGER GENERATED ALWAYS AS IDENTITY,
      UNIQUE (listing_id, code)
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
      created_at TEXT NOT NULL,
      expires_at TEXT,
      cancelled_by TEXT,
      cancelled_at TEXT,
      refundable INTEGER,
      house_rules TEXT NOT NULL DEFAULT '${JSON.stringify(DEFAULT_HOUSE_RULES)}',
      confirmed_at TEXT,
      promotion_code_id TEXT REFERENCES promotion_codes(id),
      nightly_prices TEXT,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    -- A booking made, or whose dates changed, before its nights' prices were kept has none: they were never recorded.
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS nightly_prices TEXT;
    CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id, created_at);
    CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id, created_at);
    CREATE INDEX IF NOT EXISTS bookings_by_host ON bookings (host_id, check_in);
    CREATE UNIQUE INDEX IF NOT EXISTS bookings_by_idempotency_key
      ON bookings (traveller_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS bookings_by_expiry ON bookings (status, expires_at);
    CREATE INDEX IF NOT EXISTS bookings_by_confirmation ON bookings (status, confirmed_at);
    -- A night is booked once per listing: the primary key is what keeps two bookings from taking the same night.
    CREATE TABLE IF NOT EXISTS booked_nights (
      listing_id TEXT NOT NULL REFERENCES listings(id),
      night TEXT NOT NULL,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      PRIMARY KEY (listing_id, night)
    );
    -- Every change of a booking's state, in the order it was made: seq is what orders them.
    CREATE TABLE IF NOT EXISTS booking_history (
      seq INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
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
      seq INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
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
    -- of the list is by saved_at, then by seq, which is the order the rows were inserted in.
    CREATE TABLE IF NOT EXISTS favourites (
      account_id TEXT NOT NULL REFERENCES accounts(id),
      listing_id TEXT NOT NULL REFERENCES listings(id),
      saved_at TEXT NOT NULL,
      seq INTEGER GENERATED ALWAYS AS IDENTITY,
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
      expires_at TEXT NOT NULL,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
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
    -- A payment of a booking's total at the payment provider, under the provider's id. It is requires_payment until the
    -- provider's webhook says it requires action, succeeded or failed; a payment that requires action has the page the
    -- traveller acts at. A booking may have several, one after another, when one fails.
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('requires_payment', 'requires_action', 'succeeded', 'failed')),
      pay_url TEXT NOT NULL,
      action_url TEXT,
      fee INTEGER,
      created_at TEXT NOT NULL,
      paid_at TEXT,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE INDEX IF NOT EXISTS payments_by_booking ON payments (booking_id);
    -- A refund a host asked for, of one payment of a booking that succeeded: any amount, with the reason the host gave and
    -- the account that gave it. It is owed until the provider has a refund of it pending or succeeded (see the refunds).
    CREATE TABLE IF NOT EXISTS host_refunds (
      id TEXT PRIMARY KEY,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      payment_id TEXT NOT NULL REFERENCES payments(id),
      amount INTEGER NOT NULL,
      reason TEXT NOT NULL,
      by_account_id TEXT NOT NULL REFERENCES accounts(id),
      created_at TEXT NOT NULL,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE INDEX IF NOT EXISTS host_refunds_by_booking ON host_refunds (booking_id, created_at);
    CREATE INDEX IF NOT EXISTS host_refunds_by_payment ON host_refunds (payment_id);
    -- A refund the provider was asked for, of a payment that succeeded. Its status is what the provider said last: pending
    -- until it says it succeeded or failed. A payment can have several. A refund a host asked for names its host_refunds
    -- row; the one a cancelled or lapsed booking owes names none.
    CREATE TABLE IF NOT EXISTS refunds (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL REFERENCES payments(id),
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      amount INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
      created_at TEXT NOT NULL,
      host_refund_id TEXT REFERENCES host_refunds(id),
      succeeded_at TEXT,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE INDEX IF NOT EXISTS refunds_by_payment ON refunds (payment_id);
    CREATE INDEX IF NOT EXISTS refunds_by_booking ON refunds (booking_id);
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
      created_at TEXT NOT NULL,
      paid_at TEXT,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE INDEX IF NOT EXISTS payouts_by_booking ON payouts (booking_id);
    CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, created_at);
    -- A payout is of one booking or of several, listed in payout_bookings. It is kept under OpenStay's own id before the
    -- provider is asked for it, with the key it is asked with, so a retry asks with the same one. Once the provider opens
    -- it, its provider_id is kept too, which is what the provider's webhooks name; until then it is not listed. The
    -- reference is what the provider was given: the booking's id for a payout of one booking, else the payout's own id.
    ALTER TABLE payouts ADD COLUMN IF NOT EXISTS provider_id TEXT;
    ALTER TABLE payouts ADD COLUMN IF NOT EXISTS reference TEXT;
    ALTER TABLE payouts ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
    -- A payout made before payout_bookings had one booking here: booking_id, which a payout now leaves empty.
    ALTER TABLE payouts ALTER COLUMN booking_id DROP NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS payouts_by_provider_id ON payouts (provider_id);
    CREATE TABLE IF NOT EXISTS payout_bookings (
      payout_id TEXT NOT NULL REFERENCES payouts(id),
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      amount INTEGER NOT NULL,
      PRIMARY KEY (payout_id, booking_id)
    );
    CREATE INDEX IF NOT EXISTS payout_bookings_by_booking ON payout_bookings (booking_id);
    -- The payouts made before those columns and this table each paid one booking, and were opened under the provider's id.
    INSERT INTO payout_bookings (payout_id, booking_id, amount)
      SELECT id, booking_id, amount FROM payouts WHERE booking_id IS NOT NULL ON CONFLICT DO NOTHING;
    UPDATE payouts SET provider_id = id, reference = booking_id, idempotency_key = 'payout:' || booking_id
      WHERE booking_id IS NOT NULL AND provider_id IS NULL;
    ALTER TABLE payouts ALTER COLUMN reference SET NOT NULL;
    ALTER TABLE payouts ALTER COLUMN idempotency_key SET NOT NULL;
    -- A host's payout schedule: daily, each booking paid once due, when no row is kept; or weekly, everything due paid in
    -- one payout on the weekday (in UTC). Changing it changes when what is due is paid, never whether.
    CREATE TABLE IF NOT EXISTS payout_schedules (
      host_id TEXT PRIMARY KEY REFERENCES accounts(id),
      schedule TEXT NOT NULL CHECK (schedule IN ('daily', 'weekly')),
      weekday TEXT CHECK (weekday IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')),
      set_at TEXT NOT NULL,
      CHECK ((schedule = 'weekly') = (weekday IS NOT NULL))
    );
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
      closed_at TEXT,
      seq INTEGER GENERATED ALWAYS AS IDENTITY
    );
    CREATE INDEX IF NOT EXISTS disputes_by_booking ON disputes (booking_id);
    -- A receipt for a movement of a traveller's money that succeeded: a payment, or a refund, of the booking. Numbered from 1
    -- across OpenStay, with no gap and no number given twice: each is the next after the highest kept, made in the write
    -- transaction that records the success, so it is kept if and only if the success is. One success has one receipt.
    CREATE TABLE IF NOT EXISTS receipts (
      number INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('payment', 'refund')),
      source_id TEXT NOT NULL,
      booking_id TEXT NOT NULL REFERENCES bookings(id),
      amount INTEGER NOT NULL,
      at TEXT NOT NULL,
      UNIQUE (kind, source_id)
    );
    CREATE INDEX IF NOT EXISTS receipts_by_booking ON receipts (booking_id);
`;

/**
 * The database OpenStay keeps its state in: a pool of connections to one PostgreSQL database, with the transactions and
 * the writes that go through them. A read is `get` or `all`; a write is `run`, and it is always inside a transaction, so
 * that no two writes run at once across every server on the database. Within a transaction every statement, read or
 * write, runs on the transaction's own connection, whichever function of the transaction runs it.
 */
export class Database {
  private readonly current = new AsyncLocalStorage<PoolClient>();

  constructor(private readonly pool: Pool) {}

  /** Whether the code running now is inside a transaction. */
  get inTransaction(): boolean {
    return this.current.getStore() !== undefined;
  }

  /** The rows `sql` returns for `params`, in the order it gives them. */
  async all<T = Row>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const result = await this.connection().query(sql, [...params]);
    return result.rows as T[];
  }

  /** The first row `sql` returns for `params`, or undefined when it returns none. */
  async get<T = Row>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0];
  }

  /**
   * Runs a write for `params` and answers how many rows it changed. Outside a transaction it is one of its own, so that
   * every write waits for the others.
   */
  async run(sql: string, params: readonly unknown[] = []): Promise<number> {
    if (!this.inTransaction) {
      return this.transaction(() => this.run(sql, params));
    }
    const result = await this.connection().query(sql, [...params]);
    return result.rowCount ?? 0;
  }

  /** Runs statements with no parameters, one after another, as a schema change does. */
  async exec(sql: string): Promise<void> {
    await this.connection().query(sql);
  }

  /**
   * Runs `work` in one transaction, after the write lock is taken: no other server can change what `work` checked before
   * it writes. All its writes are kept, or none if it throws. Within a transaction already, `work` joins it: the outer one
   * keeps or undoes every write.
   */
  async transaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.inTransaction) {
      return work();
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [WRITE_LOCK]);
      const result = await this.current.run(client, work);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Closes every connection. */
  async close(): Promise<void> {
    await this.pool.end();
  }

  private connection(): Pick<PoolClient, 'query'> {
    return this.current.getStore() ?? this.pool;
  }
}

/**
 * Opens the PostgreSQL database at `connectionString` and makes sure its tables exist. Every write is committed before the
 * request that made it is answered, so a server stopped abruptly loses nothing acknowledged. The schema is made under the
 * write lock, so several servers may start on one database at once. A database with no tables is prepared; one with them
 * is kept as it is.
 */
export async function openDatabase(connectionString: string): Promise<Database> {
  const pool = new Pool({
    connectionString,
    types: {
      // A count or a sum comes as a number, as it does in every other column: amounts are whole and small.
      getTypeParser: (oid: number, format?: 'text' | 'binary') =>
        oid === types.builtins.INT8 ? (value: string) => Number(value) : types.getTypeParser(oid, format),
    },
  });
  const db = new Database(pool);
  try {
    await db.transaction(() => db.exec(SCHEMA));
  } catch (error) {
    await pool.end();
    throw error;
  }
  return db;
}

/**
 * Whether `error` says a unique column or key already holds the value. Checked by its code, `23505`, the one PostgreSQL
 * gives for it.
 */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}
