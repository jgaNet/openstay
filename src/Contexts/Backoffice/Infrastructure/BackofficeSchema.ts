/**
 * The Backoffice tables (ADR 70). One row per administrator decision, written with the decision and never changed or removed: a row
 * has no update and no delete, and its id is the one the entry was born with.
 */
export const BACKOFFICE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS audit_entries (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    at TEXT NOT NULL,
    admin_id TEXT NOT NULL,
    action TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    note TEXT
  );
  CREATE INDEX IF NOT EXISTS audit_entries_by_subject ON audit_entries (subject_id, at, seq);
`;
