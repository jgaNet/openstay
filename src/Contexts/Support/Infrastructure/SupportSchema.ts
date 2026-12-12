/**
 * The Support tables (ADR 74, ADR 77). A claim is one row, with its answer and its decision kept on it. A booking has at most one claim not
 * decided: the partial unique index holds it, whatever the code checks first. `status` is the claim's status, kept for the index and the
 * queue. A ticket is one row too, its messages kept as one JSON array in the order they were written, so the row and its messages are saved
 * together at one version.
 */
export const SUPPORT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS claims (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL,
    opened_by TEXT NOT NULL,
    opened_by_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL,
    answer_text TEXT,
    answer_by TEXT,
    answer_at TEXT,
    decision_outcome TEXT,
    decision_note TEXT,
    decision_by TEXT,
    decision_at TEXT,
    decision_amount INTEGER,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE claims ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'stay';
  CREATE UNIQUE INDEX IF NOT EXISTS claims_one_undecided ON claims (booking_id) WHERE status <> 'decided';
  CREATE INDEX IF NOT EXISTS claims_by_booking ON claims (booking_id, created_at, seq);
  CREATE INDEX IF NOT EXISTS claims_to_decide ON claims (status, created_at, seq);
  CREATE TABLE IF NOT EXISTS tickets (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL,
    messages TEXT NOT NULL,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tickets_by_account ON tickets (account_id, created_at, seq);
  CREATE INDEX IF NOT EXISTS tickets_by_status ON tickets (status, created_at, seq);
`;
