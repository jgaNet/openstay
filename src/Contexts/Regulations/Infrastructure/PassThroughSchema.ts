/**
 * The pass-through countries table (feature 90, ADR 89). There is one row at most: `singleton` is 1, so the table holds the one list the
 * aggregate is. `countries` is the codes joined by commas, in alphabetical order, and '' for an empty list. `version` is the one the
 * aggregate was read at and saved over (CONC-OPTIMISTIC).
 */
export const PASS_THROUGH_SCHEMA = `
  CREATE TABLE IF NOT EXISTS pass_through_countries (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    countries TEXT NOT NULL
  );
`;
