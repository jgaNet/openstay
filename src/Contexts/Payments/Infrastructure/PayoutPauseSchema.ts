/**
 * The payout pause table (feature 100). There is one row at most: `singleton` is 1, so the table holds the one fact the aggregate is,
 * for every server on the database. `paused` is 1 while payouts are paused, with `since` (ISO 8601) and `reason`. `version` is the one the
 * aggregate was read at and saved over (CONC-OPTIMISTIC).
 */
export const PAYOUT_PAUSE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payout_pause (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    paused INTEGER NOT NULL,
    since TEXT,
    reason TEXT
  );
`;
