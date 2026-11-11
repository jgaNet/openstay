/**
 * The Support tables (ADR 74). A claim is one row, with its answer and its decision kept on it. A booking has at most one claim not
 * decided: the partial unique index holds it, whatever the code checks first. `status` is the claim's status, kept for the index and the
 * queue.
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
  CREATE UNIQUE INDEX IF NOT EXISTS claims_one_undecided ON claims (booking_id) WHERE status <> 'decided';
  CREATE INDEX IF NOT EXISTS claims_by_booking ON claims (booking_id, created_at, seq);
  CREATE INDEX IF NOT EXISTS claims_to_decide ON claims (status, created_at, seq);
`;
