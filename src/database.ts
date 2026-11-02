import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Each migration brings the schema one version further; `PRAGMA user_version` records how far a
 * file has been brought. A new feature that needs a table appends a migration here.
 */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE accounts (
     id            TEXT PRIMARY KEY,
     email         TEXT NOT NULL UNIQUE,
     password_hash TEXT NOT NULL,
     roles         TEXT NOT NULL,
     created_at    TEXT NOT NULL
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     account_id TEXT NOT NULL REFERENCES accounts (id),
     created_at TEXT NOT NULL
   );`,
  `CREATE TABLE listings (
     id                  TEXT PRIMARY KEY,
     host_id             TEXT NOT NULL REFERENCES accounts (id),
     title               TEXT NOT NULL,
     city                TEXT NOT NULL,
     capacity            INTEGER NOT NULL,
     nightly_price       INTEGER NOT NULL,
     cleaning_fee        INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     status              TEXT NOT NULL CHECK (status IN ('draft', 'published', 'suspended', 'archived')),
     created_at          TEXT NOT NULL
   );
   CREATE INDEX listings_by_host ON listings (host_id, created_at);`,
  `ALTER TABLE listings ADD COLUMN published_at TEXT;
   -- Listings published before this migration are dated by when they were created: nothing better is kept.
   UPDATE listings SET published_at = created_at WHERE status = 'published';`,
  `ALTER TABLE listings ADD COLUMN min_nights INTEGER NOT NULL DEFAULT 1 CHECK (min_nights BETWEEN 1 AND 365);
   ALTER TABLE listings ADD COLUMN max_nights INTEGER NOT NULL DEFAULT 365 CHECK (max_nights BETWEEN 1 AND 365);
   -- A night is in this table while its host has blocked it. Each listing has a night at most once.
   CREATE TABLE blocked_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     PRIMARY KEY (listing_id, night)
   );`,
  `-- The city's tourist tax per guest and per night, in cents. 0 until the host declares one.
   ALTER TABLE listings ADD COLUMN tourist_tax INTEGER NOT NULL DEFAULT 0 CHECK (tourist_tax >= 0);`,
  `-- A quote is kept as it was given: its lines, total and policy are written once and never changed.
   -- \`lines_json\` holds the lines in order, as { label, for, amount }.
   CREATE TABLE quotes (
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
     created_at          TEXT NOT NULL
   );`,
  `-- A booking keeps what its quote showed: \`lines_json\` as in the quote, its total and policy.
   -- \`idempotency_key\` is the key a traveller sent with the request, if any: one key makes one booking per traveller.
   CREATE TABLE bookings (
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
     status              TEXT NOT NULL CHECK (status IN ('confirmed')),
     idempotency_key     TEXT,
     created_at          TEXT NOT NULL,
     UNIQUE (traveller_id, idempotency_key)
   );
   CREATE INDEX bookings_by_traveller ON bookings (traveller_id, created_at);
   CREATE INDEX bookings_by_listing ON bookings (listing_id, created_at);
   -- A night is in this table while a booking holds it. A listing has each night at most once, so no two
   -- bookings ever hold the same night, whichever connection or server writes them.
   CREATE TABLE booked_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     booking_id TEXT NOT NULL REFERENCES bookings (id),
     PRIMARY KEY (listing_id, night)
   );
   CREATE INDEX booked_nights_by_booking ON booked_nights (booking_id);`,
  `-- A listing is booked at once (\`instant\`) or on request (\`request\`). Listings are instant until their host says so.
   ALTER TABLE listings ADD COLUMN booking_mode TEXT NOT NULL DEFAULT 'instant' CHECK (booking_mode IN ('instant', 'request'));
   -- A booking's status now says where it stands. A waiting request holds its nights until \`expires_at\`, and has
   -- no expiry once decided. SQLite cannot change a CHECK in place, so bookings are rebuilt under their own name:
   -- they are copied aside first, and booked_nights, which refers to them, is rebuilt too.
   CREATE TABLE booked_nights_kept AS SELECT listing_id, night, booking_id FROM booked_nights;
   DROP TABLE booked_nights;
   CREATE TABLE bookings_kept AS SELECT * FROM bookings;
   DROP TABLE bookings;
   CREATE TABLE bookings (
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
     status              TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'declined', 'expired')),
     expires_at          TEXT,
     idempotency_key     TEXT,
     created_at          TEXT NOT NULL,
     UNIQUE (traveller_id, idempotency_key),
     CHECK ((status = 'requested') = (expires_at IS NOT NULL))
   );
   INSERT INTO bookings
     (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines_json, total,
      cancellation_policy, status, expires_at, idempotency_key, created_at)
     SELECT id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines_json, total,
            cancellation_policy, status, NULL, idempotency_key, created_at
       FROM bookings_kept;
   DROP TABLE bookings_kept;
   CREATE INDEX bookings_by_traveller ON bookings (traveller_id, created_at);
   CREATE INDEX bookings_by_listing ON bookings (listing_id, created_at);
   CREATE INDEX bookings_waiting ON bookings (expires_at) WHERE status = 'requested';
   CREATE TABLE booked_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     booking_id TEXT NOT NULL REFERENCES bookings (id),
     PRIMARY KEY (listing_id, night)
   );
   INSERT INTO booked_nights (listing_id, night, booking_id)
     SELECT listing_id, night, booking_id FROM booked_nights_kept;
   DROP TABLE booked_nights_kept;
   CREATE INDEX booked_nights_by_booking ON booked_nights (booking_id);`,
  `-- A confirmed booking can be cancelled. A cancelled booking keeps who cancelled it (\`cancelled_by\`), when
   -- (\`cancelled_at\`) and what is owed back (\`refundable\`, in cents); all three are set together, and only then.
   -- Its nights are freed when it is cancelled, so booked_nights is rebuilt with bookings, as in the migration before.
   CREATE TABLE booked_nights_kept AS SELECT listing_id, night, booking_id FROM booked_nights;
   DROP TABLE booked_nights;
   CREATE TABLE bookings_kept AS SELECT * FROM bookings;
   DROP TABLE bookings;
   CREATE TABLE bookings (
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
     status              TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'declined', 'expired', 'cancelled')),
     expires_at          TEXT,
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
     )
   );
   INSERT INTO bookings
     (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines_json, total,
      cancellation_policy, status, expires_at, idempotency_key, created_at)
     SELECT id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines_json, total,
            cancellation_policy, status, expires_at, idempotency_key, created_at
       FROM bookings_kept;
   DROP TABLE bookings_kept;
   CREATE INDEX bookings_by_traveller ON bookings (traveller_id, created_at);
   CREATE INDEX bookings_by_listing ON bookings (listing_id, created_at);
   CREATE INDEX bookings_waiting ON bookings (expires_at) WHERE status = 'requested';
   CREATE TABLE booked_nights (
     listing_id TEXT NOT NULL REFERENCES listings (id),
     night      TEXT NOT NULL,
     booking_id TEXT NOT NULL REFERENCES bookings (id),
     PRIMARY KEY (listing_id, night)
   );
   INSERT INTO booked_nights (listing_id, night, booking_id)
     SELECT listing_id, night, booking_id FROM booked_nights_kept;
   DROP TABLE booked_nights_kept;
   CREATE INDEX booked_nights_by_booking ON booked_nights (booking_id);`,
  `-- Every change of a booking's state is kept, in the order it happened (\`seq\`): the \`status\` it changed to, the
   -- account that made the change (\`by_account_id\`, null when nobody did: an instant booking, an expiry) and \`at\`.
   -- Bookings made before this migration get one entry: the state they were in. Only what the booking row keeps is
   -- known of them: who requested, declined or cancelled it, and when a cancellation happened. Otherwise the entry is
   -- dated by when the booking was made, and a confirmed booking's \`by_account_id\` is null whether or not it was accepted.
   CREATE TABLE booking_history (
     seq           INTEGER PRIMARY KEY,
     booking_id    TEXT NOT NULL REFERENCES bookings (id),
     status        TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'declined', 'expired', 'cancelled')),
     by_account_id TEXT REFERENCES accounts (id),
     at            TEXT NOT NULL
   );
   CREATE INDEX booking_history_by_booking ON booking_history (booking_id, seq);
   INSERT INTO booking_history (booking_id, status, by_account_id, at)
     SELECT id,
            status,
            CASE
              WHEN status = 'requested' THEN traveller_id
              WHEN status = 'declined' THEN host_id
              WHEN status = 'cancelled' AND cancelled_by = 'traveller' THEN traveller_id
              WHEN status = 'cancelled' THEN host_id
              ELSE NULL
            END,
            CASE WHEN status = 'cancelled' THEN cancelled_at ELSE created_at END
       FROM bookings
      ORDER BY created_at, rowid;`,
  `-- Each new booking has one notice for its host, written in the same transaction as the booking, so a booking that
   -- was recorded has its notice and one that was not has none. \`kind\` is what the booking was when made. The notice
   -- is kept until the notification service accepts it (\`accepted_at\`): one not yet accepted is sent again after a
   -- crash, with the same \`id\`, which the service uses to recognise it.
   CREATE TABLE notices (
     id          TEXT PRIMARY KEY,
     booking_id  TEXT NOT NULL UNIQUE REFERENCES bookings (id),
     kind        TEXT NOT NULL CHECK (kind IN ('booking-confirmed', 'booking-requested')),
     host_id     TEXT NOT NULL REFERENCES accounts (id),
     created_at  TEXT NOT NULL,
     accepted_at TEXT
   );
   CREATE INDEX notices_unaccepted ON notices (created_at) WHERE accepted_at IS NULL;`,
  `-- A listing's amenities, as a JSON list in the order the product lists them (\`amenities_json\`). Empty until declared.
   -- \`house_rules_json\` holds what the listing allows and its check-in and check-out times, as { pets, smoking, events,
   -- checkInFrom, checkOutBefore }. A quote and a booking keep the rules they were given, in the same form.
   -- No listing had house rules declared before this migration, so the defaults are what every earlier quote and
   -- booking gave: nothing allowed, arrival from 15:00 and departure before 11:00.
   ALTER TABLE listings ADD COLUMN amenities_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(amenities_json));
   ALTER TABLE listings ADD COLUMN house_rules_json TEXT NOT NULL
     DEFAULT '{"pets":false,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}'
     CHECK (json_valid(house_rules_json));
   ALTER TABLE quotes ADD COLUMN house_rules_json TEXT NOT NULL
     DEFAULT '{"pets":false,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}'
     CHECK (json_valid(house_rules_json));
   ALTER TABLE bookings ADD COLUMN house_rules_json TEXT NOT NULL
     DEFAULT '{"pets":false,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}'
     CHECK (json_valid(house_rules_json));`,
  `-- A traveller saves a listing to their favourites: an account has each listing at most once. \`saved_at\` says when it
   -- was saved, and the favourites are listed the most recently saved first.
   CREATE TABLE favourites (
     account_id TEXT NOT NULL REFERENCES accounts (id),
     listing_id TEXT NOT NULL REFERENCES listings (id),
     saved_at   TEXT NOT NULL,
     PRIMARY KEY (account_id, listing_id)
   );
   CREATE INDEX favourites_by_account ON favourites (account_id, saved_at);`,
  `-- A listing's location, in degrees: \`latitude\` from -90 to 90 and \`longitude\` from -180 to 180. Both are null until
   -- the host places the listing, and the application sets them together. A listing with no location is found by no area.
   ALTER TABLE listings ADD COLUMN latitude REAL CHECK (latitude BETWEEN -90 AND 90);
   ALTER TABLE listings ADD COLUMN longitude REAL CHECK (longitude BETWEEN -180 AND 180);`,
  `-- A host may price a night apart from the listing's nightly price: \`nightly_price\` is that night's price in cents, at
   -- least 100. A night is in this table while a season prices it; a night not in it costs the listing's nightly price.
   -- Bookings and quotes keep the prices they were given, so a change here does not reach them.
   CREATE TABLE seasonal_prices (
     listing_id    TEXT NOT NULL REFERENCES listings (id),
     night         TEXT NOT NULL,
     nightly_price INTEGER NOT NULL CHECK (nightly_price >= 100),
     PRIMARY KEY (listing_id, night)
   );`,
  `-- A host gives a weekly and a monthly discount for longer stays, each a whole percentage from 0 to 50. Both are 0 until
   -- the host sets them, which is what every listing had before this migration: no discount.
   ALTER TABLE listings ADD COLUMN weekly_percent INTEGER NOT NULL DEFAULT 0 CHECK (weekly_percent BETWEEN 0 AND 50);
   ALTER TABLE listings ADD COLUMN monthly_percent INTEGER NOT NULL DEFAULT 0 CHECK (monthly_percent BETWEEN 0 AND 50);`,
  `-- A host sets how many days of notice a stay needs (\`min_notice_days\`, 0 to 30) and how many days ahead it may start
   -- (\`max_advance_days\`, 1 to 730). Days are counted from today to the check-in date, in UTC. A listing has these until
   -- its host sets them: no notice, and a stay may start up to 365 days ahead.
   ALTER TABLE listings ADD COLUMN min_notice_days INTEGER NOT NULL DEFAULT 0 CHECK (min_notice_days BETWEEN 0 AND 30);
   ALTER TABLE listings ADD COLUMN max_advance_days INTEGER NOT NULL DEFAULT 365 CHECK (max_advance_days BETWEEN 1 AND 730);`,
  `-- A host sets the days of the week a stay may start on (\`check_in_days_json\`) and end on (\`check_out_days_json\`), each
   -- a JSON list of day names from monday to sunday, never empty. Every day is allowed until the host sets them, which is
   -- what every listing had before this migration.
   ALTER TABLE listings ADD COLUMN check_in_days_json TEXT NOT NULL
     DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]'
     CHECK (json_valid(check_in_days_json) AND json_array_length(check_in_days_json) > 0);
   ALTER TABLE listings ADD COLUMN check_out_days_json TEXT NOT NULL
     DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]'
     CHECK (json_valid(check_out_days_json) AND json_array_length(check_out_days_json) > 0);`,
  `-- A traveller changes the dates of a confirmed booking, which stays confirmed: the change is a step of its history,
   -- \`changed\`, made by the traveller. SQLite cannot change a CHECK in place, so the history is rebuilt under its own
   -- name, keeping every entry's \`seq\` so the order does not change. Nothing else refers to it.
   CREATE TABLE booking_history_kept AS SELECT seq, booking_id, status, by_account_id, at FROM booking_history;
   DROP TABLE booking_history;
   CREATE TABLE booking_history (
     seq           INTEGER PRIMARY KEY,
     booking_id    TEXT NOT NULL REFERENCES bookings (id),
     status        TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'declined', 'expired', 'cancelled', 'changed')),
     by_account_id TEXT REFERENCES accounts (id),
     at            TEXT NOT NULL
   );
   INSERT INTO booking_history (seq, booking_id, status, by_account_id, at)
     SELECT seq, booking_id, status, by_account_id, at FROM booking_history_kept;
   DROP TABLE booking_history_kept;
   CREATE INDEX booking_history_by_booking ON booking_history (booking_id, seq);`,
  `-- A traveller holds nights of a listing while deciding: a hold keeps its stay, its guests, the time it was made and the
   -- time it ends (\`expires_at\`). Its nights are in \`held_nights\`, one row a night, so a listing has each night held at
   -- most once. A hold ends when it is released, when a booking of its traveller uses it, or when its time passes.
   CREATE TABLE holds (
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
   CREATE INDEX held_nights_by_hold ON held_nights (hold_id);`,
  `-- A professional host lets its places as a company: an organisation is owned by the host who created it (\`owner_id\`), and
   -- has a name of 1 to 100 characters. A listing belongs to one organisation at most (\`organisation_id\`, null until its
   -- host moves it there). No listing was in an organisation before this migration.
   CREATE TABLE organisations (
     id         TEXT PRIMARY KEY,
     owner_id   TEXT NOT NULL REFERENCES accounts (id),
     name       TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX organisations_by_owner ON organisations (owner_id, created_at);
   ALTER TABLE listings ADD COLUMN organisation_id TEXT REFERENCES organisations (id);
   CREATE INDEX listings_by_organisation ON listings (organisation_id);`,
  `-- An organisation's owner adds accounts as members: a \`manager\` acts on the organisation's listings as their host may, and a
   -- \`viewer\` only reads them. An account is a member of an organisation at most once, in one role. No member before this.
   CREATE TABLE organisation_members (
     organisation_id TEXT NOT NULL REFERENCES organisations (id),
     account_id      TEXT NOT NULL REFERENCES accounts (id),
     role            TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
     added_at        TEXT NOT NULL,
     PRIMARY KEY (organisation_id, account_id)
   );
   CREATE INDEX organisation_members_by_account ON organisation_members (account_id);`,
  `-- The conditions a booking was under, kept as versions, oldest first. A version is numbered from 1 (\`version\`), and says
   -- when it began (\`since\`), who brought it (\`by_account_id\`) and what it was: the dates, guests, lines, total, cancellation
   -- policy and house rules. The first version is the booking's own, brought by its traveller when it was made; each change
   -- of dates adds one, brought by its traveller. A version never changes: the triggers refuse an update or a delete.
   -- A file made before this migration gets the first version from the quote each booking was made on, which kept exactly
   -- what the booking was given. A booking changed before it has one more version: its dates, lines and total as they were
   -- after its last change, dated by that change. The dates of any earlier change were not kept, so they are not recovered.
   CREATE TABLE booking_conditions (
     booking_id          TEXT NOT NULL REFERENCES bookings (id),
     version             INTEGER NOT NULL CHECK (version >= 1),
     since               TEXT NOT NULL,
     by_account_id       TEXT NOT NULL REFERENCES accounts (id),
     check_in            TEXT NOT NULL,
     check_out           TEXT NOT NULL,
     guests              INTEGER NOT NULL,
     lines_json          TEXT NOT NULL CHECK (json_valid(lines_json)),
     total               INTEGER NOT NULL,
     cancellation_policy TEXT NOT NULL,
     house_rules_json    TEXT NOT NULL CHECK (json_valid(house_rules_json)),
     PRIMARY KEY (booking_id, version)
   );
   CREATE TRIGGER booking_conditions_no_update BEFORE UPDATE ON booking_conditions
   BEGIN
     SELECT RAISE(ABORT, 'a version of a booking conditions never changes');
   END;
   CREATE TRIGGER booking_conditions_no_delete BEFORE DELETE ON booking_conditions
   BEGIN
     SELECT RAISE(ABORT, 'a version of a booking conditions is never deleted');
   END;
   INSERT INTO booking_conditions
     (booking_id, version, since, by_account_id, check_in, check_out, guests, lines_json, total, cancellation_policy,
      house_rules_json)
     SELECT b.id, 1, b.created_at, b.traveller_id, q.check_in, q.check_out, q.guests, q.lines_json, q.total,
            q.cancellation_policy, q.house_rules_json
       FROM bookings AS b
       JOIN quotes AS q ON q.id = b.quote_id;
   INSERT INTO booking_conditions
     (booking_id, version, since, by_account_id, check_in, check_out, guests, lines_json, total, cancellation_policy,
      house_rules_json)
     SELECT b.id, 2, h.at, h.by_account_id, b.check_in, b.check_out, b.guests, b.lines_json, b.total,
            b.cancellation_policy, b.house_rules_json
       FROM bookings AS b
       JOIN booking_history AS h ON h.booking_id = b.id AND h.status = 'changed'
      WHERE h.seq = (SELECT MAX(seq) FROM booking_history WHERE booking_id = b.id AND status = 'changed');`,
  `-- A host's payout account with the payment provider: \`id\` is the provider's id, and the host it pays is \`host_id\`, which
  -- has one at most. \`status\` changes only when the provider says so, by an \`account.updated\` webhook. \`status_at\` is when
  -- the event that set it was created (unix seconds), so an older event delivered late does not undo a newer one. No
  -- account existed before this migration.
  CREATE TABLE payout_accounts (
    id             TEXT PRIMARY KEY,
    host_id        TEXT NOT NULL UNIQUE REFERENCES accounts (id),
    status         TEXT NOT NULL CHECK (status IN ('pending', 'enabled', 'disabled')),
    onboarding_url TEXT NOT NULL,
    status_at      INTEGER,
    created_at     TEXT NOT NULL
  );`,
  `-- A booking is paid through the provider, by a payment of its total. Each attempt is kept, numbered from 1 (\`attempt\`): a
  -- payment that failed stays, and the traveller pays again with the next attempt. \`status\` changes only when the provider
  -- says so, by a payment.succeeded (\`paid\`, with its \`fee\` in cents) or payment.failed (\`failed\`) webhook, and a payment
  -- that is paid or failed never changes again. \`id\` is the provider's id. At most one payment of a booking is under way
  -- (pending) and at most one is paid. No booking had a payment before this migration.
  CREATE TABLE payments (
    id          TEXT PRIMARY KEY,
    booking_id  TEXT NOT NULL REFERENCES bookings (id),
    attempt     INTEGER NOT NULL CHECK (attempt >= 1),
    amount      INTEGER NOT NULL CHECK (amount >= 0),
    pay_url     TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'failed')),
    fee         INTEGER CHECK (fee >= 0),
    created_at  TEXT NOT NULL,
    UNIQUE (booking_id, attempt),
    CHECK ((status = 'paid') = (fee IS NOT NULL))
  );
  CREATE UNIQUE INDEX payments_one_pending ON payments (booking_id) WHERE status = 'pending';
  CREATE UNIQUE INDEX payments_one_paid ON payments (booking_id) WHERE status = 'paid';`,
  `-- A pending payment whose provider asks the traveller to act (strong authentication) keeps the page the traveller acts on.
   -- Such a payment is still pending: it reads as requires_action while this is set, and it is cleared once it settles.
   ALTER TABLE payments ADD COLUMN action_url TEXT;`,
  `-- Each webhook event the provider sent that OpenStay has applied, by the event's \`id\`. An event is applied in the same
  -- transaction that records it, so a repeat of an applied event changes nothing and one that failed part-way leaves no record.
  CREATE TABLE webhook_events (
    id          TEXT PRIMARY KEY,
    type        TEXT NOT NULL,
    created     INTEGER NOT NULL,
    received_at TEXT NOT NULL
  );
  -- The page the traveller acts on is kept with the creation time (unix seconds) of the event that set it, so an older
  -- \`payment.requires_action\` delivered late does not replace a newer one. No page time exists before this migration.
  ALTER TABLE payments ADD COLUMN action_at INTEGER;`,
  `-- A confirmed booking owes its payment by \`payment_due_by\`: its confirmation plus the payment time limit, set when it is
  -- confirmed and never changed. A booking still unpaid past that time lapses (\`lapsed\`): its nights are free again, and its
  -- history gains a \`lapsed\` step, made by nobody. SQLite cannot change a CHECK in place, so bookings is rebuilt under its
  -- own name, and booked_nights and booking_history, which refer to it or carry a CHECK of their own, are rebuilt with it.
  -- A booking confirmed before this migration owes its payment an hour after its confirmation, the default limit: the time of
  -- its \`confirmed\` step of history, or else its creation.
  CREATE TABLE booked_nights_kept AS SELECT listing_id, night, booking_id FROM booked_nights;
  DROP TABLE booked_nights;
  CREATE TABLE booking_history_kept AS SELECT seq, booking_id, status, by_account_id, at FROM booking_history;
  DROP TABLE booking_history;
  CREATE TABLE bookings_kept AS SELECT * FROM bookings;
  DROP TABLE bookings;
  CREATE TABLE bookings (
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
    house_rules_json    TEXT NOT NULL CHECK (json_valid(house_rules_json)),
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
  INSERT INTO bookings
    (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines_json, total,
     cancellation_policy, house_rules_json, status, expires_at, payment_due_by, idempotency_key, created_at,
     cancelled_by, cancelled_at, refundable)
    SELECT k.id, k.quote_id, k.listing_id, k.traveller_id, k.host_id, k.check_in, k.check_out, k.guests, k.nights,
           k.lines_json, k.total, k.cancellation_policy, k.house_rules_json, k.status, k.expires_at,
           CASE WHEN k.status IN ('confirmed', 'cancelled') THEN strftime('%Y-%m-%dT%H:%M:%fZ', julianday(COALESCE(
             (SELECT h.at FROM booking_history_kept AS h
               WHERE h.booking_id = k.id AND h.status = 'confirmed' ORDER BY h.seq DESC LIMIT 1),
             k.created_at)) + 3600.0 / 86400.0) END,
           k.idempotency_key, k.created_at, k.cancelled_by, k.cancelled_at, k.refundable
      FROM bookings_kept AS k;
  DROP TABLE bookings_kept;
  CREATE INDEX bookings_by_traveller ON bookings (traveller_id, created_at);
  CREATE INDEX bookings_by_listing ON bookings (listing_id, created_at);
  CREATE INDEX bookings_waiting ON bookings (expires_at) WHERE status = 'requested';
  -- The confirmed bookings still owing payment, by when they are due: the lapse looks for those past it.
  CREATE INDEX bookings_owing ON bookings (payment_due_by) WHERE status = 'confirmed';
  CREATE TABLE booked_nights (
    listing_id TEXT NOT NULL REFERENCES listings (id),
    night      TEXT NOT NULL,
    booking_id TEXT NOT NULL REFERENCES bookings (id),
    PRIMARY KEY (listing_id, night)
  );
  INSERT INTO booked_nights (listing_id, night, booking_id)
    SELECT listing_id, night, booking_id FROM booked_nights_kept;
  DROP TABLE booked_nights_kept;
  CREATE INDEX booked_nights_by_booking ON booked_nights (booking_id);
  CREATE TABLE booking_history (
    seq           INTEGER PRIMARY KEY,
    booking_id    TEXT NOT NULL REFERENCES bookings (id),
    status        TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'declined', 'expired', 'cancelled', 'changed', 'lapsed')),
    by_account_id TEXT REFERENCES accounts (id),
    at            TEXT NOT NULL
  );
  INSERT INTO booking_history (seq, booking_id, status, by_account_id, at)
    SELECT seq, booking_id, status, by_account_id, at FROM booking_history_kept;
  DROP TABLE booking_history_kept;
  CREATE INDEX booking_history_by_booking ON booking_history (booking_id, seq);`,
  `-- A payment that succeeds for a booking that has lapsed is refunded in full. OpenStay asks the provider for the refund, with the
  -- booking's id as the reference, and keeps each refund as the provider reports it: \`pending\` when asked, then \`succeeded\` or
  -- \`failed\` by the provider's webhooks. \`id\` is the provider's id. A payment has at most one refund pending or succeeded.
  -- \`refund_attempts\` counts the answers the provider gave to the requests for a payment's refund, so each new request carries
  -- a new idempotency key. No payment was refunded before this migration.
  ALTER TABLE payments ADD COLUMN refund_attempts INTEGER NOT NULL DEFAULT 0 CHECK (refund_attempts >= 0);
  CREATE TABLE refunds (
    id          TEXT PRIMARY KEY,
    payment_id  TEXT NOT NULL REFERENCES payments (id),
    booking_id  TEXT NOT NULL REFERENCES bookings (id),
    amount      INTEGER NOT NULL CHECK (amount >= 0),
    status      TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
    created_at  TEXT NOT NULL
  );
  CREATE UNIQUE INDEX refunds_one_live ON refunds (payment_id) WHERE status IN ('pending', 'succeeded');`,
  `-- A payment can be refunded more than once: by its cancellation or lapse, which OpenStay asks for itself (\`by_account_id\` is
  -- null), and by its host, by hand, with the account that did it and a reason of 1 to 200 characters. Each refund has OpenStay's
  -- \`id\` and, once the provider has answered its request, the provider's \`provider_id\`. A refund the provider reported before its
  -- answer arrived has the provider's id as its \`id\`, until the answer joins the two. \`requested\` is a refund OpenStay has not had
  -- granted yet: it counts with \`pending\` and \`succeeded\` toward what the payment has refunded, so the refunds of a payment never
  -- exceed it. \`failed\` counts for nothing, and a host refund that failed is requested again. \`attempts\` counts the refusals of a
  -- host refund, so each new request carries a new key. The refunds before this migration were the provider's, and keep their id.
  CREATE TABLE refunds_kept AS SELECT id, payment_id, booking_id, amount, status, created_at FROM refunds;
  DROP TABLE refunds;
  CREATE TABLE refunds (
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
    CHECK ((by_account_id IS NULL) = (reason IS NULL))
  );
  INSERT INTO refunds (id, provider_id, payment_id, booking_id, amount, reason, by_account_id, status, attempts, created_at)
    SELECT id, id, payment_id, booking_id, amount, NULL, NULL, status, 0, created_at FROM refunds_kept;
  DROP TABLE refunds_kept;
  CREATE INDEX refunds_by_payment ON refunds (payment_id, status);
  CREATE INDEX refunds_by_booking ON refunds (booking_id, created_at);`,
  `-- A paid booking pays its host what it earned, once, through the provider, to the host's payout account (\`account_id\`), for
  -- \`amount\` cents, with the booking's id as the reference. \`booking_id\` is unique: a booking is paid at most once, however
  -- many rounds or crashes there are. \`id\` is OpenStay's; the provider's id is \`provider_id\`, once the provider has answered.
  -- A payout is \`requested\` until then, \`pending\` once the provider accepted it, and \`paid\` or \`failed\` by the provider's
  -- \`payout.paid\` or \`payout.failed\` webhook, which are final. No booking had a payout before this migration.
  CREATE TABLE payouts (
    id          TEXT PRIMARY KEY,
    provider_id TEXT UNIQUE,
    booking_id  TEXT NOT NULL UNIQUE REFERENCES bookings (id),
    host_id     TEXT NOT NULL REFERENCES accounts (id),
    account_id  TEXT NOT NULL,
    amount      INTEGER NOT NULL CHECK (amount >= 1),
    status      TEXT NOT NULL CHECK (status IN ('requested', 'pending', 'paid', 'failed')),
    created_at  TEXT NOT NULL
  );
  CREATE INDEX payouts_by_host ON payouts (host_id, created_at);`,
  `-- A failed payout is owed again: the booking's next payout replaces it, so a booking can have several payouts. At most one of
  -- them is live, that is \`requested\`, \`pending\` or \`paid\`: the partial unique index keeps it so, which is what the table's
  -- \`booking_id\` being unique used to keep. The payouts before this migration keep their ids, statuses and times.
  CREATE TABLE payouts_kept AS SELECT id, provider_id, booking_id, host_id, account_id, amount, status, created_at FROM payouts;
  DROP TABLE payouts;
  CREATE TABLE payouts (
    id          TEXT PRIMARY KEY,
    provider_id TEXT UNIQUE,
    booking_id  TEXT NOT NULL REFERENCES bookings (id),
    host_id     TEXT NOT NULL REFERENCES accounts (id),
    account_id  TEXT NOT NULL,
    amount      INTEGER NOT NULL CHECK (amount >= 1),
    status      TEXT NOT NULL CHECK (status IN ('requested', 'pending', 'paid', 'failed')),
    created_at  TEXT NOT NULL
  );
  INSERT INTO payouts (id, provider_id, booking_id, host_id, account_id, amount, status, created_at)
    SELECT id, provider_id, booking_id, host_id, account_id, amount, status, created_at FROM payouts_kept;
  DROP TABLE payouts_kept;
  CREATE INDEX payouts_by_host ON payouts (host_id, created_at);
  CREATE INDEX payouts_by_booking ON payouts (booking_id, created_at);
  CREATE UNIQUE INDEX payouts_one_live ON payouts (booking_id) WHERE status IN ('requested', 'pending', 'paid');`,
  `-- When the provider said each movement of money happened, as an ISO time: a payment's \`paid_at\` is its \`payment.succeeded\`
  -- webhook's time, and a refund's or payout's \`settled_at\` is the time of the webhook, or of the provider's answer, that gave
  -- its final status (\`succeeded\`, \`paid\`, or \`failed\`). Movements before this migration are dated by when they were made:
  -- nothing better is kept.
  ALTER TABLE payments ADD COLUMN paid_at TEXT;
  UPDATE payments SET paid_at = created_at WHERE status = 'paid';
  ALTER TABLE refunds ADD COLUMN settled_at TEXT;
  UPDATE refunds SET settled_at = created_at WHERE status IN ('succeeded', 'failed');
  ALTER TABLE payouts ADD COLUMN settled_at TEXT;
  UPDATE payouts SET settled_at = created_at WHERE status IN ('paid', 'failed');`,
  `-- A host may declare a due booking paid when it was paid outside OpenStay, in cash or by a transfer the host arranged. Such a
  -- booking has one row here: the amount declared (\`amount\`, the booking's total), who declared it (\`by_account_id\`) and when. It
  -- is never paid through the provider, never verified, never lapses, and gives no payout, so no payment row exists for it.
  -- No booking was declared before this migration.
  CREATE TABLE declared_payments (
    booking_id    TEXT PRIMARY KEY REFERENCES bookings (id),
    amount        INTEGER NOT NULL CHECK (amount >= 0),
    by_account_id TEXT NOT NULL REFERENCES accounts (id),
    declared_at   TEXT NOT NULL
  );`,
  `-- A bank may take a payment back: the provider says it opened a dispute (\`dispute.created\`) and later that it closed it, won or
  -- lost (\`dispute.closed\`). A dispute has the provider's \`id\`, the payment and booking it is for, and the \`amount\` disputed.
  -- \`outcome\` is null while the dispute is open; once closed it is \`won\` or \`lost\`, with \`closed_at\` set in the same step.
  -- No dispute was opened before this migration.
  CREATE TABLE disputes (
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
  CREATE INDEX disputes_by_booking ON disputes (booking_id);`,
];

/**
 * Runs `work` as one transaction that takes the database's write lock from its start, so no other writer, in this
 * process or another one on the same file, runs between its checks and its writes. Any refusal rolls it back.
 */
export function inWriteTransaction<T>(database: DatabaseSync, work: () => T): T {
  database.exec('BEGIN IMMEDIATE;');
  try {
    const result = work();
    database.exec('COMMIT;');
    return result;
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

/**
 * Opens (creating it and its folder if needed) the SQLite file at `path`, and brings its schema up
 * to date. Writes are committed as they happen, so a server stopped abruptly keeps what it answered.
 */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true });
  }
  const database = new DatabaseSync(path);
  database.exec('PRAGMA journal_mode = WAL;');
  // A migration may rebuild a table, which SQLite does with foreign key checks off. They are turned on again below.
  database.exec('PRAGMA foreign_keys = OFF;');
  // Several servers may share the file: a writer waits for another's transaction rather than failing at once.
  database.exec('PRAGMA busy_timeout = 5000;');

  const { user_version: version } = database.prepare('PRAGMA user_version').get() as { user_version: number };
  MIGRATIONS.forEach((migration, index) => {
    if (index < version) {
      return;
    }
    database.exec('BEGIN;');
    try {
      database.exec(migration);
      database.exec(`PRAGMA user_version = ${index + 1};`);
      database.exec('COMMIT;');
    } catch (error) {
      database.exec('ROLLBACK;');
      throw error;
    }
  });
  database.exec('PRAGMA foreign_keys = ON;');
  return database;
}
