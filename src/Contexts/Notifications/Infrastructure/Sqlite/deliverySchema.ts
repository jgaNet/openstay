/**
 * The deliveries' table, created with the application's database. A delivery's id is the notice's id; a booking has
 * at most one delivery (docs/adr/0010-notifying-the-host.md). `accepted` turns to 1 once, when the service answers 2xx.
 */
export const deliverySchema = `
  CREATE TABLE IF NOT EXISTS deliveries (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    host_id TEXT NOT NULL,
    booking_id TEXT NOT NULL UNIQUE,
    accepted INTEGER NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS deliveries_owed ON deliveries (accepted);
`;
