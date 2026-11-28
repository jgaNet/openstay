/**
 * The exchange rates table (feature 88, ADR 87). There is one row at most: `singleton` is 1, so the table holds the one set of rates the
 * aggregate is. A rate is an integer in millionths, and a currency with no rate is NULL. `version` is the one the aggregate was read at
 * and saved over (CONC-OPTIMISTIC).
 */
export const EXCHANGE_RATES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS exchange_rates (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    chf INTEGER,
    gbp INTEGER,
    jpy INTEGER
  );
`;
