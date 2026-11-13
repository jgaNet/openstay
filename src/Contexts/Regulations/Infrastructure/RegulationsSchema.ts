/**
 * The Regulations tables (feature 79, ADR 81). One row per city, unique by its name, holding the rules the city has now: its version is
 * the one the aggregate was read at and saved over (CONC-OPTIMISTIC). `required` is 1 or 0. The tourist tax rule (feature 91, ADR 90) is
 * kept in columns that are null while no rule is set.
 */
export const REGULATIONS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS city_rules (
    id TEXT PRIMARY KEY,
    city TEXT NOT NULL UNIQUE,
    required INTEGER NOT NULL,
    pattern TEXT,
    version INTEGER NOT NULL
  );
  ALTER TABLE city_rules ADD COLUMN IF NOT EXISTS tourist_tax_kind TEXT;
  ALTER TABLE city_rules ADD COLUMN IF NOT EXISTS tourist_tax_amount INTEGER;
  ALTER TABLE city_rules ADD COLUMN IF NOT EXISTS tourist_tax_percent INTEGER;
  ALTER TABLE city_rules ADD COLUMN IF NOT EXISTS tourist_tax_cap INTEGER;
  ALTER TABLE city_rules ADD COLUMN IF NOT EXISTS children_under INTEGER;
`;
