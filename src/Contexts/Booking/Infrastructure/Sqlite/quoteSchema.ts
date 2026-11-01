/**
 * The quotes' table, created with the application's database (Bootstrap/Fastify/database.ts). A quote is a row
 * written once; its lines are kept as JSON, read back whole, since a quote is never looked into line by line.
 */
export const quoteSchema = `
  CREATE TABLE IF NOT EXISTS quotes (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    nights INTEGER NOT NULL,
    lines TEXT NOT NULL,
    total INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    house_pets INTEGER NOT NULL DEFAULT 0,
    house_smoking INTEGER NOT NULL DEFAULT 0,
    house_events INTEGER NOT NULL DEFAULT 0,
    house_check_in_from TEXT NOT NULL DEFAULT '15:00',
    house_check_out_before TEXT NOT NULL DEFAULT '11:00',
    created_at TEXT NOT NULL,
    valid_until TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS quotes_by_traveller ON quotes (traveller_id, created_at);
`;
