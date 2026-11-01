/**
 * The calendars' tables, created with the application's database (Bootstrap/Fastify/database.ts). A night held by a
 * request keeps the moment its hold ends in `held_until`; a confirmed booking's night has none (NULL).
 */
export const calendarSchema = `
  CREATE TABLE IF NOT EXISTS listing_calendars (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS blocked_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
  CREATE TABLE IF NOT EXISTS taken_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    held_until TEXT,
    holder_id TEXT,
    PRIMARY KEY (listing_id, night)
  );
`;
