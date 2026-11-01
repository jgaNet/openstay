/**
 * The holds' table, created with the application's database (Bootstrap/Fastify/database.ts). A hold is added once and then
 * changes once, when it is released or used; each change is at a version of its own. Its nights are in the calendars, in
 * `taken_nights`, under the hold's id (docs/adr/0021-holds-and-the-nights-they-hold.md).
 */
export const holdSchema = `
  CREATE TABLE IF NOT EXISTS holds (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS holds_by_traveller ON holds (traveller_id, status, expires_at);
`;
