import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';

export type Row = Record<string, unknown>;
export type Param = string | number | null;

/**
 * The store, as the application sees it: statements, and transactions in which every statement of the
 * work runs (found through the async context, so that the work need not pass its connection around).
 */
export interface Database {
  rows(sql: string, params: Param[]): Promise<Row[]>;
  run(sql: string, params: Param[]): Promise<number>;
  transaction<T>(work: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Counts and sums come back as numbers: every amount and time OpenStay keeps fits in one.
pg.types.setTypeParser(pg.types.builtins.INT8, value => Number(value));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, value => Number(value));

const schema = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_key TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  roles TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS listings (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  title TEXT NOT NULL,
  city TEXT NOT NULL,
  city_key TEXT NOT NULL,
  capacity BIGINT NOT NULL,
  nightly_price BIGINT NOT NULL,
  cleaning_fee BIGINT NOT NULL,
  cancellation_policy TEXT NOT NULL,
  status TEXT NOT NULL,
  min_nights BIGINT NOT NULL DEFAULT 1,
  max_nights BIGINT NOT NULL DEFAULT 365,
  tourist_tax BIGINT NOT NULL DEFAULT 0,
  booking_mode TEXT NOT NULL DEFAULT 'instant',
  created_at BIGINT NOT NULL,
  first_published_at BIGINT,
  amenities BIGINT NOT NULL DEFAULT 0,
  pets BIGINT NOT NULL DEFAULT 0,
  smoking BIGINT NOT NULL DEFAULT 0,
  events BIGINT NOT NULL DEFAULT 0,
  check_in_from TEXT NOT NULL DEFAULT '15:00',
  check_out_before TEXT NOT NULL DEFAULT '11:00',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  weekly_percent BIGINT NOT NULL DEFAULT 0,
  monthly_percent BIGINT NOT NULL DEFAULT 0,
  min_notice_days BIGINT NOT NULL DEFAULT 0,
  max_advance_days BIGINT NOT NULL DEFAULT 365,
  check_in_days BIGINT NOT NULL DEFAULT 127,
  check_out_days BIGINT NOT NULL DEFAULT 127,
  organisation_id TEXT
);
CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id);
CREATE INDEX IF NOT EXISTS listings_by_city ON listings (city_key, status);
CREATE TABLE IF NOT EXISTS blocked_nights (
  listing_id TEXT NOT NULL,
  night TEXT NOT NULL,
  PRIMARY KEY (listing_id, night)
);
CREATE TABLE IF NOT EXISTS quotes (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  traveller_id TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests BIGINT NOT NULL,
  nights BIGINT NOT NULL,
  lines TEXT NOT NULL,
  total BIGINT NOT NULL,
  cancellation_policy TEXT NOT NULL,
  valid_until BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  house_rules TEXT
);
CREATE TABLE IF NOT EXISTS bookings (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL,
  traveller_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests BIGINT NOT NULL,
  lines TEXT NOT NULL,
  total BIGINT NOT NULL,
  cancellation_policy TEXT NOT NULL,
  status TEXT NOT NULL,
  expires_at BIGINT,
  idempotency_key TEXT,
  created_at BIGINT NOT NULL,
  cancelled_by TEXT,
  cancelled_at BIGINT,
  refundable BIGINT,
  house_rules TEXT,
  due_by BIGINT,
  payment_id TEXT,
  paid_amount BIGINT,
  fee BIGINT NOT NULL DEFAULT 0,
  paid_at BIGINT,
  refunded BIGINT NOT NULL DEFAULT 0,
  declared BIGINT NOT NULL DEFAULT 0,
  UNIQUE (traveller_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS bookings_by_listing ON bookings (listing_id, check_in);
CREATE INDEX IF NOT EXISTS bookings_by_traveller ON bookings (traveller_id);
CREATE TABLE IF NOT EXISTS booking_history (
  seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id TEXT NOT NULL,
  status TEXT NOT NULL,
  by_account TEXT,
  at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS history_by_booking ON booking_history (booking_id);
CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE,
  host_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  attempts BIGINT NOT NULL DEFAULT 0,
  next_attempt_at BIGINT NOT NULL,
  accepted_at BIGINT
);
CREATE INDEX IF NOT EXISTS notices_due ON notices (accepted_at, next_attempt_at);
CREATE TABLE IF NOT EXISTS favourites (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  account_id TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  saved_at BIGINT NOT NULL,
  PRIMARY KEY (account_id, listing_id)
);
CREATE TABLE IF NOT EXISTS seasonal_prices (
  listing_id TEXT NOT NULL,
  night TEXT NOT NULL,
  nightly_price BIGINT NOT NULL,
  PRIMARY KEY (listing_id, night)
);
CREATE TABLE IF NOT EXISTS holds (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  traveller_id TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  ended_at BIGINT,
  ended_how TEXT,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS holds_by_listing ON holds (listing_id, check_in);
CREATE INDEX IF NOT EXISTS holds_by_traveller ON holds (traveller_id);
CREATE TABLE IF NOT EXISTS booking_conditions (
  booking_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  since BIGINT NOT NULL,
  by_account TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  guests BIGINT NOT NULL,
  lines TEXT NOT NULL,
  total BIGINT NOT NULL,
  cancellation_policy TEXT NOT NULL,
  house_rules TEXT,
  PRIMARY KEY (booking_id, version)
);
CREATE TABLE IF NOT EXISTS organisations (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id);
CREATE TABLE IF NOT EXISTS organisation_members (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  role TEXT NOT NULL,
  added_at BIGINT NOT NULL,
  PRIMARY KEY (organisation_id, account_id)
);
CREATE INDEX IF NOT EXISTS members_by_account ON organisation_members (account_id);
CREATE TABLE IF NOT EXISTS payout_accounts (
  host_id TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  provider_id TEXT UNIQUE,
  onboarding_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  status_since BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  amount BIGINT NOT NULL,
  status TEXT NOT NULL,
  pay_url TEXT,
  action_url TEXT,
  fee BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_by_booking ON payments (booking_id);
CREATE TABLE IF NOT EXISTS refunds (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount BIGINT NOT NULL,
  reason TEXT,
  by_account TEXT,
  payment_id TEXT,
  status TEXT NOT NULL,
  attempt BIGINT NOT NULL DEFAULT 0,
  provider_id TEXT,
  created_at BIGINT NOT NULL,
  refunded_at BIGINT
);
CREATE INDEX IF NOT EXISTS refunds_by_booking ON refunds (booking_id);
CREATE INDEX IF NOT EXISTS refunds_by_status ON refunds (status);
CREATE TABLE IF NOT EXISTS refund_attempts (
  provider_id TEXT PRIMARY KEY,
  refund_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payouts (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL,
  account TEXT NOT NULL,
  amount BIGINT NOT NULL,
  reference TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_id TEXT UNIQUE,
  created_at BIGINT NOT NULL,
  settled_at BIGINT
);
CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, created_at);
CREATE TABLE IF NOT EXISTS payout_items (
  payout_id TEXT NOT NULL,
  booking_id TEXT NOT NULL,
  amount BIGINT NOT NULL,
  PRIMARY KEY (payout_id, booking_id)
);
CREATE INDEX IF NOT EXISTS payout_items_by_booking ON payout_items (booking_id);
CREATE TABLE IF NOT EXISTS ledger (
  seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  type TEXT NOT NULL,
  amount BIGINT NOT NULL,
  reference TEXT NOT NULL,
  at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_by_host ON ledger (host_id, at);
CREATE INDEX IF NOT EXISTS ledger_by_time ON ledger (at);
CREATE TABLE IF NOT EXISTS disputes (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  amount BIGINT NOT NULL,
  status TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  closed_at BIGINT
);
CREATE INDEX IF NOT EXISTS disputes_by_booking ON disputes (booking_id);
CREATE TABLE IF NOT EXISTS promotion_codes (
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL,
  code TEXT NOT NULL,
  percent BIGINT NOT NULL,
  uses BIGINT NOT NULL,
  used BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  UNIQUE (listing_id, code)
);
CREATE TABLE IF NOT EXISTS receipts (
  number BIGINT PRIMARY KEY,
  kind TEXT NOT NULL,
  booking_id TEXT NOT NULL,
  traveller_id TEXT NOT NULL,
  amount BIGINT NOT NULL,
  source TEXT NOT NULL UNIQUE,
  at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS receipts_by_traveller ON receipts (traveller_id, number);
CREATE TABLE IF NOT EXISTS payout_schedules (
  host_id TEXT PRIMARY KEY,
  schedule TEXT NOT NULL,
  weekday TEXT
);
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at BIGINT NOT NULL
);
`;

/**
 * Columns added by later requests, with the value every row had before (so that a database prepared by
 * an earlier version reads as it did then): added when a table lacks them.
 */
const columns: [table: string, column: string, definition: string][] = [
  // request 41: the guests the price includes, and the fee per guest above them and per night
  ['listings', 'extra_from_guests', 'BIGINT'],
  ['listings', 'extra_per_guest', 'BIGINT'],
  // request 42: the last-minute discount
  ['listings', 'last_minute_days', 'BIGINT'],
  ['listings', 'last_minute_percent', 'BIGINT'],
  // request 43: the code a quote applied; request 44: each night of a stay at its price
  ['quotes', 'code', 'TEXT'],
  ['quotes', 'code_id', 'TEXT'],
  ['quotes', 'nightly_prices', 'TEXT'],
  ['bookings', 'nightly_prices', 'TEXT'],
  // request 50: when an account was closed
  ['accounts', 'closed_at', 'BIGINT'],
];

/** Every transaction takes this lock first: writers never decide on the same state, in one server or two. */
const WRITERS = 7240;
/** Taken while a server prepares the database, so that two servers starting at once do it once. */
const PREPARING = 7241;

/** `?` placeholders, as the statements are written, become PostgreSQL's `$1`, `$2`… */
const numbered = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

/**
 * The PostgreSQL database at `url`. A transaction runs on a connection of its own, which the
 * statements of its work find through the async context; it takes the writers' lock first, so that
 * transactions, in this process or another on the same database, run one after the other, each on
 * what the one before committed. A statement outside a transaction runs on any connection.
 */
class Postgres implements Database {
  private readonly inside = new AsyncLocalStorage<pg.PoolClient>();

  constructor(private readonly pool: pg.Pool) {}

  private connection(): pg.Pool | pg.PoolClient {
    return this.inside.getStore() ?? this.pool;
  }

  async rows(sql: string, params: Param[]) {
    return (await this.connection().query(numbered(sql), params)).rows as Row[];
  }

  async run(sql: string, params: Param[]) {
    return (await this.connection().query(numbered(sql), params)).rowCount ?? 0;
  }

  async transaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.inside.getStore()) return work();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [WRITERS]);
      const result = await this.inside.run(client, work);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  close() {
    return this.pool.end();
  }
}

/** Connects to the database at `url`, and prepares it when it is empty (request 40). */
export async function openDatabase(url: string): Promise<Database> {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on('error', () => undefined);
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [PREPARING]);
    await client.query(schema);
    for (const [table, column, definition] of columns)
      await client.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${definition}`);
    await client.query('SELECT pg_advisory_unlock($1)', [PREPARING]);
  } finally {
    client.release();
  }
  return new Postgres(pool);
}

/** Runs `work` in a transaction: every statement it makes is in it, and none of it stays when it throws. */
export const transaction = <T>(db: Database, work: () => Promise<T>) => db.transaction(work);

export const one = async (db: Database, sql: string, ...params: Param[]) =>
  (await db.rows(sql, params))[0] as Row | undefined;

export const all = (db: Database, sql: string, ...params: Param[]) => db.rows(sql, params);

/** Runs a statement that changes rows, and gives how many it changed. */
export const run = (db: Database, sql: string, ...params: Param[]) => db.run(sql, params);
