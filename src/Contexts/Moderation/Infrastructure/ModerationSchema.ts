/**
 * The Moderation tables (ADR 66). A case is one row per subject that was reported (a message, a review or a listing), and a report one
 * row per report of it, open until an administrator closes it. The tables of the earlier cases (`reports` for a message or a review,
 * `moderation_cases` and `moderation_listing_reports` for a listing) are kept as they were, and their rows are copied into the case
 * tables: `ON CONFLICT DO NOTHING` makes the copy cost nothing when it has run already. An earlier message or review is kept in the
 * case `earlier:<kind>:<subject id>`, which the copy names the same way every time.
 *
 * An account's watch (ADR 71) is one row per account, with the cancellations and first messages that can still count, and a flag one row
 * per flag raised; one flag of a kind per account and day is also what the database holds to.
 *
 * A case keeps the account its subject belongs to (`owner_id`, ADR 154): null for a case kept before, until a new report of it. A report
 * keeps the appeal made on it, if any: its reason, when, and how and by whom it was answered (`appeal_*`, all null without one).
 */
export const MODERATION_SCHEMA = `
  CREATE TABLE IF NOT EXISTS reports (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    message_id TEXT,
    conversation_id TEXT,
    sender_id TEXT,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    reported_at TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'message';
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS review_id TEXT;
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS review_kind TEXT;
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS booking_id TEXT;
  ALTER TABLE reports ADD COLUMN IF NOT EXISTS review_author_id TEXT;
  CREATE TABLE IF NOT EXISTS moderation_cases (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS moderation_listing_reports (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    case_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT,
    reported_at TEXT NOT NULL,
    status TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS moderation_listing_reports_one_open
    ON moderation_listing_reports (listing_id, reporter_id) WHERE status = 'OPEN';
  CREATE TABLE IF NOT EXISTS moderation_subject_cases (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    subject_kind TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    UNIQUE (subject_kind, subject_id)
  );
  CREATE TABLE IF NOT EXISTS moderation_case_reports (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    case_id TEXT NOT NULL,
    subject_kind TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT,
    reported_at TEXT NOT NULL,
    status TEXT NOT NULL,
    note TEXT,
    closed_by TEXT,
    closed_at TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS moderation_case_reports_one_open_listing
    ON moderation_case_reports (subject_id, reporter_id) WHERE status = 'OPEN' AND subject_kind = 'listing';
  CREATE INDEX IF NOT EXISTS moderation_case_reports_queue ON moderation_case_reports (status, reported_at, seq);
  ALTER TABLE moderation_subject_cases ADD COLUMN IF NOT EXISTS owner_id TEXT;
  ALTER TABLE moderation_case_reports ADD COLUMN IF NOT EXISTS appeal_reason TEXT;
  ALTER TABLE moderation_case_reports ADD COLUMN IF NOT EXISTS appeal_made_at TEXT;
  ALTER TABLE moderation_case_reports ADD COLUMN IF NOT EXISTS appeal_status TEXT;
  ALTER TABLE moderation_case_reports ADD COLUMN IF NOT EXISTS appeal_note TEXT;
  ALTER TABLE moderation_case_reports ADD COLUMN IF NOT EXISTS appeal_answered_by TEXT;
  ALTER TABLE moderation_case_reports ADD COLUMN IF NOT EXISTS appeal_answered_at TEXT;
  CREATE INDEX IF NOT EXISTS moderation_case_reports_appeals ON moderation_case_reports (appeal_status, appeal_made_at);
  CREATE TABLE IF NOT EXISTS moderation_account_watches (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL UNIQUE,
    cancellations TEXT NOT NULL,
    first_messages TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS moderation_account_flags (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    watch_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    day TEXT NOT NULL,
    at TEXT NOT NULL,
    UNIQUE (account_id, kind, day)
  );
  CREATE INDEX IF NOT EXISTS moderation_account_flags_newest ON moderation_account_flags (at DESC, seq DESC);
`;

/** What changed the moderation tables once (ADR 208): a report may be of a review, and the earlier cases and reports are copied into the cases by subject. */
export const MODERATION_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-07-reports-of-reviews',
    `
  ALTER TABLE reports ALTER COLUMN message_id DROP NOT NULL;
  ALTER TABLE reports ALTER COLUMN conversation_id DROP NOT NULL;
  ALTER TABLE reports ALTER COLUMN sender_id DROP NOT NULL;
`,
  ],
  [
    '2026-12-07-moderation-cases-by-subject',
    `
  INSERT INTO moderation_subject_cases (id, subject_kind, subject_id, version)
    SELECT id, 'listing', listing_id, version FROM moderation_cases
    ON CONFLICT DO NOTHING;
  INSERT INTO moderation_subject_cases (id, subject_kind, subject_id, version)
    SELECT DISTINCT 'earlier:' || kind || ':' || subject, kind, subject, 1
    FROM (SELECT kind, CASE WHEN kind = 'review' THEN review_id ELSE message_id END AS subject FROM reports) AS earlier
    ON CONFLICT DO NOTHING;
  INSERT INTO moderation_case_reports (id, case_id, subject_kind, subject_id, reporter_id, reason, details, reported_at, status)
    SELECT r.id, c.id, 'listing', r.listing_id, r.reporter_id, r.reason, r.details, r.reported_at, r.status
    FROM moderation_listing_reports AS r JOIN moderation_cases AS c ON c.id = r.case_id
    ON CONFLICT DO NOTHING;
  INSERT INTO moderation_case_reports (id, case_id, subject_kind, subject_id, reporter_id, reason, details, reported_at, status)
    SELECT id, 'earlier:' || kind || ':' || subject, kind, subject, reporter_id, reason, NULL, reported_at, status
    FROM (SELECT *, CASE WHEN kind = 'review' THEN review_id ELSE message_id END AS subject FROM reports) AS earlier
    ON CONFLICT DO NOTHING;
`,
  ],
];
