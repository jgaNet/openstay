/**
 * The Regulations tables (feature 79, ADR 81). One row per city, unique by its name, holding the rule the city has now: its version is
 * the one the aggregate was read at and saved over (CONC-OPTIMISTIC). `required` is 1 or 0.
 */
export const REGULATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS city_rules (
    id TEXT PRIMARY KEY,
    city TEXT NOT NULL UNIQUE,
    required INTEGER NOT NULL,
    pattern TEXT,
    version INTEGER NOT NULL
  );
`;
