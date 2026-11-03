import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, PoolClient, types } from 'pg';

/** A row as PostgreSQL returns it: column name to value. */
export type Row = Record<string, unknown>;

// Counts and sums come back as bigint and numeric, which the driver would hand over as strings. Every such figure here is far
// below 2^53, so they are read as numbers.
types.setTypeParser(types.builtins.INT8, value => Number(value));
types.setTypeParser(types.builtins.NUMERIC, value => Number(value));

/** The lock every write transaction takes first, so writers run one at a time, in this process or another one on the database. */
const WRITE_LOCK = 0x6f70656e;

/**
 * Each migration brings the schema one version further; `schema_version` records how far the database has been brought. A new
 * feature that needs a table appends a migration here. The first one is the schema as it stands at the start of the PostgreSQL
 * store: a database starts empty, so it is built in one step.
 *
 * Rules the schema keeps, which the application relies on:
 * - A time is an ISO string, kept as text, and so is every JSON document (`*_json`); `is_json` checks the latter.
 * - `seq` is the order rows were written in. Lists break ties with it, as they once did with SQLite's rowid.
 */
export const MIGRATIONS: readonly string[] = [
  `-- A JSON document is kept as text. This is the check that it parses.
   CREATE FUNCTION is_json(candidate TEXT) RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
   BEGIN
     PERFORM candidate::jsonb;
     RETURN TRUE;
   EXCEPTION WHEN others THEN
     RETURN FALSE;
   END
   $$;

   -- An account signs in with its email and password. Its roles are a JSON list, in the order the product lists them.
   CREATE TABLE accounts (
     seq           BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id            TEXT PRIMARY KEY,
     email         TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     roles         TEXT NOT NULL,
     created_at    TEXT NOT NULL
   );
   -- A token is kept only as its hash, so the database alone cannot sign anyone in.
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     account_id TEXT NOT NULL REFERENCES accounts (id),
     created_at TEXT NOT NULL
   );

   -- A professional host lets its places as a company: an organisation is owned by the host who created it, and has a name of 1
   -- to 100 characters. A listing belongs to one organisation at most.
   CREATE TABLE organisations (
     seq        BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id         TEXT PRIMARY KEY,
     owner_id   TEXT NOT NULL REFERENCES accounts (id),
     name       TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX organisations_by_owner ON organisations (owner_id, created_at);
   -- An organisation's owner adds accounts as members: a \`manager\` acts on the organisation's listings as their host may, and a
   -- \`viewer\` only reads them. An account is a member of an organisation at most once, in one role.
   CREATE TABLE organisation_members (
     seq             BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     organisation_id TEXT NOT NULL REFERENCES organisations (id),
     account_id      TEXT NOT NULL REFERENCES accounts (id),
     role            TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
     added_at        TEXT NOT NULL,
     PRIMARY KEY (organisation_id, account_id)
   );
   CREATE INDEX organisation_members_by_account ON organisation_members (account_id);

   -- A listing is what a host offers. A listing is booked at once (\`instant\`) or on request (\`request\`).
   -- \`house_rules_json\` holds what the listing allows and its check-in and check-out times, as { pets, smoking, events,
   -- checkInFrom, checkOutBefore }; a quote and a booking keep the rules they were given, in the same form.
   -- \`latitude\` and \`longitude\` are null until the host places the listing, and are set together.
   CREATE TABLE listings (
     seq                 BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id                  TEXT PRIMARY KEY,
     host_id             TEXT NOT NULL REFERENCES accounts (id),
     title               TEXT NOT NULL,
     city                TEXT NOT NULL,
     capacity            INTEGER NOT NULL,
     nightly_price       INTEGER NOT NULL,
     cleaning_fee        INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     status              TEXT NOT NULL CHECK (status IN ('draft', 'published', 'suspended', 'archived')),
     created_at          TEXT NOT NULL,
     published_at        TEXT,
     min_nights          INTEGER NOT NULL DEFAULT 1 CHECK (min_nights BETWEEN 1 AND 365),
     max_nights          INTEGER NOT NULL DEFAULT 365 CHECK (max_nights BETWEEN 1 AND 365),
     tourist_tax         INTEGER NOT NULL DEFAULT 0 CHECK (tourist_tax >= 0),
     booking_mode        TEXT NOT NULL DEFAULT 'instant' CHECK (booking_mode IN ('instant', 'request')),
     amenities_json      TEXT NOT NULL DEFAULT '[]' CHECK (is_json(amenities_json)),
     house_rules_json    TEXT NOT NULL
       DEFAULT '{"pets":false,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}'
       CHECK (is_json(house_rules_json)),
     latitude            DOUBLE PRECISION CHECK (latitude BETWEEN -90 AND 90),
     longitude           DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180),
     weekly_percent      INTEGER NOT NULL DEFAULT 0 CHECK (weekly_percent BETWEEN 0 AND 50),
     monthly_percent     INTEGER NOT NULL DEFAULT 0 CHECK (monthly_percent BETWEEN 0 AND 50),
     min_notice_days     INTEGER NOT NULL DEFAULT 0 CHECK (min_notice_days BETWEEN 0 AND 30),
     max_advance_days    INTEGER NOT NULL DEFAULT 365 CHECK (max_advance_days BETWEEN 1 AND 730),
     check_in_days_json  TEXT NOT NULL
       DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]'
       CHECK (is_json(check_in_days_json) AND jsonb_array_length(check_in_days_json::jsonb) > 0),
     check_out_days_json TEXT NOT NULL
       DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]'
       CHECK (is_json(check_out_days_json) AND jsonb_array_length(check_out_days_json::jsonb) > 0),
     organisation_id     TEXT REFERENCES organisations (id)
   );
   CREATE INDEX listings_by_host ON listings (host_id, created_at);
   CREATE INDEX listings_by_organisation ON listings (organisation_id);
   -- A night is in this table while its host has blocked it. Each listing has a night at most once.
   CREATE TABLE blocked_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     PRIMARY KEY (listing_id, night)
   );
   -- A host may price a night apart from the listing's nightly price: \`nightly_price\` is that night's price in cents, at least 100.
   -- Bookings and quotes keep the prices they were given, so a change here does not reach them.
   CREATE TABLE seasonal_prices (
     listing_id    TEXT NOT NULL REFERENCES listings (id),
     night         TEXT NOT NULL,
     nightly_price INTEGER NOT NULL CHECK (nightly_price >= 100),
     PRIMARY KEY (listing_id, night)
   );
   -- A traveller saves a listing to their favourites: an account has each listing at most once, the most recently saved first.
   CREATE TABLE favourites (
     seq        BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     account_id TEXT NOT NULL REFERENCES accounts (id),
     listing_id TEXT NOT NULL REFERENCES listings (id),
     saved_at   TEXT NOT NULL,
     PRIMARY KEY (account_id, listing_id)
   );
   CREATE INDEX favourites_by_account ON favourites (account_id, saved_at);

   -- A quote is a price a viewer was shown for a stay of a listing, valid until \`valid_until\`.
   CREATE TABLE quotes (
     seq                 BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id                  TEXT PRIMARY KEY,
     listing_id          TEXT NOT NULL REFERENCES listings (id),
     viewer_id           TEXT NOT NULL REFERENCES accounts (id),
     check_in            TEXT NOT NULL,
     check_out           TEXT NOT NULL,
     guests              INTEGER NOT NULL,
     nights              INTEGER NOT NULL,
     lines_json          TEXT NOT NULL,
     total               INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     valid_until         TEXT NOT NULL,
     created_at          TEXT NOT NULL,
     house_rules_json    TEXT NOT NULL
       DEFAULT '{"pets":false,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}'
       CHECK (is_json(house_rules_json))
   );

   -- A traveller holds nights of a listing while deciding: a hold keeps its stay, its guests, the time it was made and the time it
   -- ends (\`expires_at\`). Its nights are in \`held_nights\`, one row a night, so a listing has each night held at most once.
   CREATE TABLE holds (
     seq         BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id          TEXT PRIMARY KEY,
     listing_id  TEXT NOT NULL REFERENCES listings (id),
     account_id  TEXT NOT NULL REFERENCES accounts (id),
     check_in    TEXT NOT NULL,
     check_out   TEXT NOT NULL,
     guests      INTEGER NOT NULL CHECK (guests >= 1),
     nights      INTEGER NOT NULL CHECK (nights >= 1),
     expires_at  TEXT NOT NULL,
     created_at  TEXT NOT NULL
   );
   CREATE INDEX holds_by_account ON holds (account_id, created_at);
   CREATE TABLE held_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     hold_id    TEXT NOT NULL REFERENCES holds (id),
     PRIMARY KEY (listing_id, night)
   );
   CREATE INDEX held_nights_by_hold ON held_nights (hold_id);

   -- A booking keeps what its quote showed. \`idempotency_key\` is the key a traveller sent with the request, if any: one key makes
   -- one booking per traveller. A requested booking holds its nights until \`expires_at\`, and has none once decided. A confirmed
   -- booking owes its payment by \`payment_due_by\`, set when it is confirmed and never changed.
   CREATE TABLE bookings (
     seq                 BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id                  TEXT PRIMARY KEY,
     quote_id            TEXT NOT NULL REFERENCES quotes (id),
     listing_id          TEXT NOT NULL REFERENCES listings (id),
     traveller_id        TEXT NOT NULL REFERENCES accounts (id),
     host_id             TEXT NOT NULL REFERENCES accounts (id),
     check_in            TEXT NOT NULL,
     check_out           TEXT NOT NULL,
     guests              INTEGER NOT NULL,
     nights              INTEGER NOT NULL,
     lines_json          TEXT NOT NULL,
     total               INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     house_rules_json    TEXT NOT NULL CHECK (is_json(house_rules_json)),
     status              TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'declined', 'expired', 'cancelled', 'lapsed')),
     expires_at          TEXT,
     payment_due_by      TEXT,
     idempotency_key     TEXT,
     created_at          TEXT NOT NULL,
     cancelled_by        TEXT CHECK (cancelled_by IN ('traveller', 'host')),
     cancelled_at        TEXT,
     refundable          INTEGER CHECK (refundable >= 0),
     UNIQUE (traveller_id, idempotency_key),
     CHECK ((status = 'requested') = (expires_at IS NOT NULL)),
     CHECK (
       (status = 'cancelled' AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND refundable IS NOT NULL)
       OR (status <> 'cancelled' AND cancelled_by IS NULL AND cancelled_at IS NULL AND refundable IS NULL)
     ),
     CHECK ((status IN ('confirmed', 'cancelled', 'lapsed')) = (payment_due_by IS NOT NULL))
   );
   CREATE INDEX bookings_by_traveller ON bookings (traveller_id, created_at);
   CREATE INDEX bookings_by_listing ON bookings (listing_id, created_at);
   CREATE INDEX bookings_waiting ON bookings (expires_at) WHERE status = 'requested';
   CREATE INDEX bookings_owing ON bookings (payment_due_by) WHERE status = 'confirmed';
   -- A night is in this table while a booking holds it. A listing has each night at most once, so no two bookings hold the same
   -- night.
   CREATE TABLE booked_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     booking_id TEXT NOT NULL REFERENCES bookings (id),
     PRIMARY KEY (listing_id, night)
   );
   CREATE INDEX booked_nights_by_booking ON booked_nights (booking_id);
   -- Every change of a booking's state is kept, in the order it happened (\`seq\`): the \`status\` it changed to, the account that made
   -- the change (\`by_account_id\`, null when nobody did) and \`at\`. A \`changed\` step is a traveller changing the dates of a confirmed
   -- booking, which stays confirmed.
   CREATE TABLE booking_history (
     seq           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     booking_id    TEXT NOT NULL REFERENCES bookings (id),
     status        TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'declined', 'expired', 'cancelled', 'changed', 'lapsed')),
     by_account_id TEXT REFERENCES accounts (id),
     at            TEXT NOT NULL
   );
   CREATE INDEX booking_history_by_booking ON booking_history (booking_id, seq);
   -- The conditions a booking was under, kept as versions, oldest first, numbered from 1 (\`version\`): when each began (\`since\`), who
   -- brought it (\`by_account_id\`) and what it was. A version never changes, and is never deleted.
   CREATE TABLE booking_conditions (
     booking_id          TEXT NOT NULL REFERENCES bookings (id),
     version             INTEGER NOT NULL CHECK (version >= 1),
     since               TEXT NOT NULL,
     by_account_id       TEXT NOT NULL REFERENCES accounts (id),
     check_in            TEXT NOT NULL,
     check_out           TEXT NOT NULL,
     guests              INTEGER NOT NULL,
     lines_json          TEXT NOT NULL CHECK (is_json(lines_json)),
     total               INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     house_rules_json    TEXT NOT NULL CHECK (is_json(house_rules_json)),
     PRIMARY KEY (booking_id, version)
   );
   CREATE FUNCTION refuse_booking_conditions_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
   BEGIN
     IF TG_OP = 'DELETE' THEN
       RAISE EXCEPTION 'a version of a booking conditions is never deleted';
     END IF;
     RAISE EXCEPTION 'a version of a booking conditions never changes';
   END
   $$;
   CREATE TRIGGER booking_conditions_no_update BEFORE UPDATE ON booking_conditions
     FOR EACH ROW EXECUTE FUNCTION refuse_booking_conditions_change();
   CREATE TRIGGER booking_conditions_no_delete BEFORE DELETE ON booking_conditions
     FOR EACH ROW EXECUTE FUNCTION refuse_booking_conditions_change();

   -- Each new booking has one notice for its host, written in the same transaction as the booking. The notice is kept until the
   -- notification service accepts it (\`accepted_at\`): one not yet accepted is sent again after a crash, with the same \`id\`.
   CREATE TABLE notices (
     seq         BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id          TEXT PRIMARY KEY,
     booking_id  TEXT NOT NULL UNIQUE REFERENCES bookings (id),
     kind        TEXT NOT NULL CHECK (kind IN ('booking-confirmed', 'booking-requested')),
     host_id     TEXT NOT NULL REFERENCES accounts (id),
     created_at  TEXT NOT NULL,
     accepted_at TEXT
   );
   CREATE INDEX notices_unaccepted ON notices (created_at) WHERE accepted_at IS NULL;

   -- A host may declare a due booking paid when it was paid outside OpenStay. Such a booking has one row here: the amount declared,
   -- who declared it and when. It is never paid through the provider, never verified, and gives no payout.
   CREATE TABLE declared_payments (
     booking_id    TEXT PRIMARY KEY REFERENCES bookings (id),
     amount        INTEGER NOT NULL CHECK (amount >= 0),
     by_account_id TEXT NOT NULL REFERENCES accounts (id),
     declared_at   TEXT NOT NULL
   );

   -- A booking is paid through the provider, by a payment of its total. Each attempt is kept, numbered from 1 (\`attempt\`). \`status\`
   -- changes only when the provider says so, and a payment that is paid or failed never changes again. \`id\` is the provider's id.
   CREATE TABLE payments (
     seq              BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id               TEXT PRIMARY KEY,
     booking_id       TEXT NOT NULL REFERENCES bookings (id),
     attempt          INTEGER NOT NULL CHECK (attempt >= 1),
     amount           INTEGER NOT NULL CHECK (amount >= 0),
     pay_url          TEXT NOT NULL,
     status           TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed')),
     fee              INTEGER CHECK (fee >= 0),
     created_at       TEXT NOT NULL,
     action_url       TEXT,
     action_at        INTEGER,
     refund_attempts  INTEGER NOT NULL DEFAULT 0 CHECK (refund_attempts >= 0),
     paid_at          TEXT,
     UNIQUE (booking_id, attempt),
     CHECK ((status = 'paid') = (fee IS NOT NULL))
   );
   CREATE UNIQUE INDEX payments_one_pending ON payments (booking_id) WHERE status = 'pending';
   CREATE UNIQUE INDEX payments_one_paid ON payments (booking_id) WHERE status = 'paid';

   -- A host's payout account with the payment provider, which the host has at most one of. \`status_at\` is when the event that set
   -- the status was created (unix seconds), so an older event delivered late does not undo a newer one.
   CREATE TABLE payout_accounts (
     id             TEXT PRIMARY KEY,
     host_id        TEXT NOT NULL UNIQUE REFERENCES accounts (id),
     status         TEXT NOT NULL CHECK (status IN ('pending', 'enabled', 'disabled')),
     onboarding_url TEXT NOT NULL,
     status_at      INTEGER,
     created_at     TEXT NOT NULL
   );

   -- A payment can be refunded more than once: by its cancellation or lapse, which OpenStay asks for itself (\`by_account_id\` is
   -- null), and by its host, by hand, with a reason of 1 to 200 characters. \`provider_id\` is the provider's id once it has answered.
   -- \`requested\` counts with \`pending\` and \`succeeded\` toward what a payment has refunded, so refunds never exceed it.
   CREATE TABLE refunds (
     seq           BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id            TEXT PRIMARY KEY,
     provider_id   TEXT UNIQUE,
     payment_id    TEXT NOT NULL REFERENCES payments (id),
     booking_id    TEXT NOT NULL REFERENCES bookings (id),
     amount        INTEGER NOT NULL CHECK (amount >= 0),
     reason        TEXT CHECK (length(reason) BETWEEN 1 AND 200),
     by_account_id TEXT REFERENCES accounts (id),
     status        TEXT NOT NULL CHECK (status IN ('requested', 'pending', 'succeeded', 'failed')),
     attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
     created_at    TEXT NOT NULL,
     settled_at    TEXT,
     CHECK ((by_account_id IS NULL) = (reason IS NULL))
   );
   CREATE INDEX refunds_by_payment ON refunds (payment_id, status);
   CREATE INDEX refunds_by_booking ON refunds (booking_id, created_at);

   -- A paid booking pays its host what it earned, through the provider, to the host's payout account, once per live payout. A
   -- failed payout is owed again, and a booking can have several payouts, of which at most one is live.
   CREATE TABLE payouts (
     seq          BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id           TEXT PRIMARY KEY,
     provider_id  TEXT UNIQUE,
     booking_id   TEXT NOT NULL REFERENCES bookings (id),
     host_id      TEXT NOT NULL REFERENCES accounts (id),
     account_id   TEXT NOT NULL,
     amount       INTEGER NOT NULL CHECK (amount >= 1),
     status       TEXT NOT NULL CHECK (status IN ('requested', 'pending', 'paid', 'failed')),
     created_at   TEXT NOT NULL,
     settled_at   TEXT
   );
   CREATE INDEX payouts_by_host ON payouts (host_id, created_at);
   CREATE INDEX payouts_by_booking ON payouts (booking_id, created_at);
   CREATE UNIQUE INDEX payouts_one_live ON payouts (booking_id) WHERE status IN ('requested', 'pending', 'paid');

   -- A bank may take a payment back: the provider opens a dispute and later closes it, won or lost.
   CREATE TABLE disputes (
     seq         BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id          TEXT PRIMARY KEY,
     payment_id  TEXT NOT NULL REFERENCES payments (id),
     booking_id  TEXT NOT NULL REFERENCES bookings (id),
     amount      INTEGER NOT NULL CHECK (amount >= 0),
     outcome     TEXT CHECK (outcome IN ('won', 'lost')),
     opened_at   TEXT NOT NULL,
     closed_at   TEXT,
     CHECK ((outcome IS NULL) = (closed_at IS NULL))
   );
   CREATE INDEX disputes_by_payment ON disputes (payment_id);
   CREATE INDEX disputes_by_booking ON disputes (booking_id);

   -- Each webhook event the provider sent that OpenStay has applied, by the event's \`id\`.
   CREATE TABLE webhook_events (
     id          TEXT PRIMARY KEY,
     type        TEXT NOT NULL,
     created     INTEGER NOT NULL,
     received_at TEXT NOT NULL
   );`,
  // The extra-guest fee of a listing: both columns are null until its host sets the fee, and are set together.
  `ALTER TABLE listings
     ADD COLUMN extra_guests_from      INTEGER CHECK (extra_guests_from BETWEEN 1 AND 20),
     ADD COLUMN extra_guests_per_night INTEGER CHECK (extra_guests_per_night >= 0),
     ADD CONSTRAINT extra_guests_set_together
       CHECK ((extra_guests_from IS NULL) = (extra_guests_per_night IS NULL));`,
  // The last-minute discount of a listing: both columns are null until its host sets it, and are set together.
  `ALTER TABLE listings
     ADD COLUMN last_minute_within_days INTEGER CHECK (last_minute_within_days BETWEEN 1 AND 30),
     ADD COLUMN last_minute_percent     INTEGER CHECK (last_minute_percent BETWEEN 0 AND 50),
     ADD CONSTRAINT last_minute_set_together
       CHECK ((last_minute_within_days IS NULL) = (last_minute_percent IS NULL));`,
  // A host's promotion code on a listing: 4 to 20 letters and digits, kept in capitals and unique on the listing, a percentage of 1 to
  // 50 off the nights, and a number of uses. `uses_left` counts down with each booking made from a quote that gave the code, and is
  // never given back, not even when such a booking is cancelled.
  `CREATE TABLE promotion_codes (
     seq        BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id         TEXT PRIMARY KEY,
     listing_id TEXT NOT NULL REFERENCES listings (id),
     code       TEXT NOT NULL CHECK (code ~ '^[A-Z0-9]{4,20}$'),
     percent    INTEGER NOT NULL CHECK (percent BETWEEN 1 AND 50),
     uses       INTEGER NOT NULL CHECK (uses BETWEEN 1 AND 2147483647),
     uses_left  INTEGER NOT NULL CHECK (uses_left BETWEEN 0 AND uses),
     created_at TEXT NOT NULL,
     UNIQUE (listing_id, code)
   );
   -- The promotion code a quote gave, in capitals: null when it gave none, or when its discount was not the one the quote applied.
   ALTER TABLE quotes ADD COLUMN code TEXT CHECK (code ~ '^[A-Z0-9]{4,20}$');`,
  // Each night of a quote and of its booking, in date order, at the price the quote gave it: a JSON list of { date, price }. A
  // quote or booking made before this kept no nights, so its list is empty: its nights were not kept when it was given.
  `ALTER TABLE quotes ADD COLUMN nightly_prices_json TEXT NOT NULL DEFAULT '[]' CHECK (is_json(nightly_prices_json));
   ALTER TABLE bookings ADD COLUMN nightly_prices_json TEXT NOT NULL DEFAULT '[]' CHECK (is_json(nightly_prices_json));`,
  // A receipt for each success the provider reported: a payment that succeeded, or a refund that did. \`number\` runs from 1 across
  // all of OpenStay, in the order the successes were handled, and is taken under the write lock in the same transaction as the
  // success. \`reference\` is the provider's id of the payment or refund, so each success has one receipt at most.
  `CREATE TABLE receipts (
     seq        BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     number     BIGINT NOT NULL UNIQUE CHECK (number >= 1),
     kind       TEXT NOT NULL CHECK (kind IN ('payment', 'refund')),
     reference  TEXT NOT NULL,
     booking_id TEXT NOT NULL REFERENCES bookings (id),
     amount     INTEGER NOT NULL CHECK (amount > 0),
     at         TEXT NOT NULL,
     UNIQUE (kind, reference)
   );
   CREATE INDEX receipts_by_booking ON receipts (booking_id);
   -- The successes kept before receipts were: each paid payment and succeeded refund, numbered in the order of their times.
   INSERT INTO receipts (number, kind, reference, booking_id, amount, at)
   SELECT ROW_NUMBER() OVER (ORDER BY at, kind, reference), kind, reference, booking_id, amount, at
     FROM (
       SELECT 'payment' AS kind, p.id AS reference, p.booking_id, p.amount, COALESCE(p.paid_at, p.created_at) AS at
         FROM payments AS p WHERE p.status = 'paid' AND p.amount > 0
       UNION ALL
       SELECT 'refund', r.provider_id, r.booking_id, r.amount, COALESCE(r.settled_at, r.created_at)
         FROM refunds AS r WHERE r.status = 'succeeded' AND r.amount > 0
     ) AS successes;`,
  // A host's payout schedule: `daily`, the default, pays each booking as it is due; `weekly` pays everything due on `weekday`
  // (UTC) in one payout. A host has one at most, and `weekday` is null for a daily schedule.
  `CREATE TABLE payout_schedules (
     host_id  TEXT PRIMARY KEY REFERENCES accounts (id),
     schedule TEXT NOT NULL CHECK (schedule IN ('daily', 'weekly')),
     weekday  TEXT CHECK (weekday IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')),
     CHECK ((schedule = 'weekly') = (weekday IS NOT NULL))
   );
   -- A payout the provider makes: one transfer to a host's account, for the payouts (below) it pays, which are one booking's
   -- each or several. \`reference\` is what the provider is given: the booking's id when one booking is paid, else the batch's own
   -- \`id\`. It is \`requested\` until the provider answers, and \`provider_id\` is the provider's id once it has.
   CREATE TABLE payout_batches (
     seq         BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
     id          TEXT PRIMARY KEY,
     provider_id TEXT UNIQUE,
     host_id     TEXT NOT NULL REFERENCES accounts (id),
     account_id  TEXT NOT NULL,
     reference   TEXT NOT NULL,
     amount      INTEGER NOT NULL CHECK (amount >= 1),
     status      TEXT NOT NULL CHECK (status IN ('requested', 'pending', 'paid', 'failed')),
     created_at  TEXT NOT NULL,
     settled_at  TEXT
   );
   CREATE INDEX payout_batches_by_host ON payout_batches (host_id, created_at);
   -- Each payout of a booking's earnings is in a batch, once it is sent: \`batch_id\` is null while it waits for its host's schedule.
   -- Its \`status\` and \`settled_at\` are the batch's, kept in step with it. Each existing payout becomes a batch of its own.
   INSERT INTO payout_batches (id, provider_id, host_id, account_id, reference, amount, status, created_at, settled_at)
     SELECT id, provider_id, host_id, account_id, booking_id, amount, status, created_at, settled_at FROM payouts ORDER BY seq;
   ALTER TABLE payouts
     ADD COLUMN batch_id TEXT REFERENCES payout_batches (id),
     DROP COLUMN provider_id;
   UPDATE payouts SET batch_id = id;
   CREATE INDEX payouts_by_batch ON payouts (batch_id);`,
  // A closed account keeps no credentials: its email and password are gone, so it cannot sign in and its email is free for a new
  // account. `closed_at` is when it closed. The account row stays, so its bookings, payments, refunds, payouts and receipts still
  // name it by its id. A null email is never equal to another, so several closed accounts can coexist.
  `ALTER TABLE accounts
     ALTER COLUMN email DROP NOT NULL,
     ALTER COLUMN password_hash DROP NOT NULL,
     ADD COLUMN closed_at TEXT,
     ADD CONSTRAINT closed_account_keeps_no_credentials
       CHECK ((closed_at IS NULL) = (email IS NOT NULL AND password_hash IS NOT NULL));`,
];

/**
 * What the application asks of its database, on the pool or inside a transaction. A call made while a transaction runs is
 * part of it, wherever it is made from, so the code below a transaction needs no connection passed to it.
 */
export class Database {
  private readonly pool: Pool;
  private readonly transactions = new AsyncLocalStorage<PoolClient>();

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  /** The rows `sql` returns for `params`. `?` marks each parameter, in order. */
  async all<T = Row>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const result = await this.query(sql, params);
    return result.rows as T[];
  }

  /** The first row `sql` returns for `params`, if it returns any. */
  async get<T = Row>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    return (await this.all<T>(sql, params))[0];
  }

  /**
   * Runs a statement that changes rows. Outside a transaction it runs as one, taking the write lock, so no change slips in
   * between another writer's checks and its writes: a statement's own change is the whole of its transaction.
   */
  async run(sql: string, params: readonly unknown[] = []): Promise<{ changes: number }> {
    if (this.inTransaction()) {
      return this.execute(sql, params);
    }
    return this.writeTransaction(() => this.execute(sql, params));
  }

  /** Runs `work` as one transaction. Any error in it rolls the whole transaction back and is thrown on. */
  async transaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.inTransaction()) {
      throw new Error('a transaction cannot start within another one');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await this.transactions.run(client, work);
      await client.query('COMMIT');
      client.release();
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
        client.release();
      } catch (rollbackError) {
        // The connection is no good any more: it is closed, not returned to the pool.
        client.release(rollbackError as Error);
      }
      throw error;
    }
  }

  /** Whether a transaction is running, so a call made now is part of it. */
  inTransaction(): boolean {
    return this.transactions.getStore() !== undefined;
  }

  /** Ends the connections the database holds. */
  async close(): Promise<void> {
    await this.pool.end();
  }

  /** Sends `sql` on the transaction's connection if one is running, else on the pool. Without parameters the statement is sent as is, so it may hold several. */
  private query(sql: string, params: readonly unknown[]) {
    const connection: Pool | PoolClient = this.transactions.getStore() ?? this.pool;
    return params.length === 0
      ? connection.query(numberParameters(sql))
      : connection.query(numberParameters(sql), [...params]);
  }

  private async execute(sql: string, params: readonly unknown[]): Promise<{ changes: number }> {
    const result = await this.query(sql, params);
    return { changes: result.rowCount ?? 0 };
  }

  /** Runs `work` as a transaction that takes the write lock first. Used by `inWriteTransaction` and by `run`. */
  private writeTransaction<T>(work: () => Promise<T>): Promise<T> {
    return this.transaction(async () => {
      await this.execute(`SELECT pg_advisory_xact_lock(${WRITE_LOCK})`, []);
      return work();
    });
  }
}

/** Runs `work` as one transaction that takes the write lock from its start, so no other writer, in this process or another one on the database, runs between its checks and its writes. Any refusal rolls it back. */
export function inWriteTransaction<T>(database: Database, work: () => Promise<T>): Promise<T> {
  return database.transaction(async () => {
    await database.run(`SELECT pg_advisory_xact_lock(${WRITE_LOCK})`);
    return work();
  });
}

/**
 * Turns the `?` markers of a statement into PostgreSQL's numbered `$1, $2, ...`, in order. Text between single quotes is left
 * alone, so a `?` inside a string literal is not a marker.
 */
export function numberParameters(sql: string): string {
  let quoted = false;
  let index = 0;
  let numbered = '';
  for (const character of sql) {
    if (character === "'") {
      quoted = !quoted;
    }
    if (character === '?' && !quoted) {
      index += 1;
      numbered += `$${index}`;
    } else {
      numbered += character;
    }
  }
  return numbered;
}

/**
 * Connects to the PostgreSQL database at `connectionString`, and brings its schema up to date. A database that has
 * been prepared is only checked; a new one gets every migration. Each migration runs in one transaction with its version,
 * so a server stopped part-way leaves the database as it was before, and another server starting at once waits for it.
 */
export async function openDatabase(connectionString: string): Promise<Database> {
  const database = new Database(connectionString);
  try {
    await inWriteTransaction(database, async () => {
      await database.run(
        'CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)',
      );
      await database.run('INSERT INTO schema_version (id, version) VALUES (1, 0) ON CONFLICT (id) DO NOTHING');
      const { version } = (await database.get<{ version: number }>('SELECT version FROM schema_version WHERE id = 1'))!;
      for (const [index, migration] of MIGRATIONS.entries()) {
        if (index < version) {
          continue;
        }
        await database.run(migration);
        await database.run('UPDATE schema_version SET version = ? WHERE id = 1', [index + 1]);
      }
    });
  } catch (error) {
    await database.close();
    throw error;
  }
  return database;
}
