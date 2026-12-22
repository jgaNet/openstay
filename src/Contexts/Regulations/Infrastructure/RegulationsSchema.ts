/**
 * The Regulations tables (feature 79, ADR 81; feature 91, ADR 90; feature 92, ADR 91). `city_rules` holds one row per city, unique by its
 * name, with the registration rule and the version the aggregate was read at and saved over (CONC-OPTIMISTIC); `required` is 1 or 0.
 * `night_cap` is the most nights a listing in the city may be let in a calendar year, `NULL` when the city has no cap (feature 93, ADR 92).
 * `city_tourist_tax_rules` holds the tourist tax rules of each city, one row per city and day the rule starts on.
 *
 * A rule set before feature 92 was kept in the columns `tourist_tax_*` of `city_rules`, with no day it was set on. Those columns are moved
 * once, to a row that starts on the day the schema moved (the earliest day known, since the day it was set was not kept), and cleared.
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
  ALTER TABLE city_rules ADD COLUMN IF NOT EXISTS night_cap INTEGER;
  CREATE TABLE IF NOT EXISTS city_tourist_tax_rules (
    city TEXT NOT NULL,
    from_date TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount INTEGER,
    percent INTEGER,
    cap_per_guest_night INTEGER,
    children_under INTEGER,
    PRIMARY KEY (city, from_date)
  );
`;

/** What changed the regulations tables once (ADR 209): the tourist tax rules kept in `city_rules` before feature 92 are moved. */
export const REGULATIONS_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-07-city-tourist-tax-rules',
    `
  INSERT INTO city_tourist_tax_rules (city, from_date, kind, amount, percent, cap_per_guest_night, children_under)
    SELECT city, CURRENT_DATE::text, tourist_tax_kind, tourist_tax_amount, tourist_tax_percent, tourist_tax_cap, children_under
    FROM city_rules WHERE tourist_tax_kind IS NOT NULL
    ON CONFLICT (city, from_date) DO NOTHING;
  UPDATE city_rules SET tourist_tax_kind = NULL, tourist_tax_amount = NULL, tourist_tax_percent = NULL, tourist_tax_cap = NULL,
    children_under = NULL WHERE tourist_tax_kind IS NOT NULL;
`,
  ],
];
