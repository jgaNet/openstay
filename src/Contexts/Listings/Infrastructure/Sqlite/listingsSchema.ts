/**
 * The listings' tables, created with the application's database (Bootstrap/Fastify/database.ts). The stay limits
 * are 1 and 365 nights until a host sets its own (docs/adr/0004-the-calendar-and-the-stay-limits.md).
 */
export const listingsSchema = `
  CREATE TABLE IF NOT EXISTS listings (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    title TEXT NOT NULL,
    city TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    nightly_price INTEGER NOT NULL,
    cleaning_fee INTEGER NOT NULL,
    cancellation_policy TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    first_published_at TEXT,
    min_nights INTEGER NOT NULL DEFAULT 1,
    max_nights INTEGER NOT NULL DEFAULT 365,
    tourist_tax INTEGER NOT NULL DEFAULT 0,
    booking_mode TEXT NOT NULL DEFAULT 'instant',
    amenities TEXT NOT NULL DEFAULT '[]',
    house_pets INTEGER NOT NULL DEFAULT 0,
    house_smoking INTEGER NOT NULL DEFAULT 0,
    house_events INTEGER NOT NULL DEFAULT 0,
    house_check_in_from TEXT NOT NULL DEFAULT '15:00',
    house_check_out_before TEXT NOT NULL DEFAULT '11:00',
    latitude REAL,
    longitude REAL,
    weekly_discount INTEGER NOT NULL DEFAULT 0,
    monthly_discount INTEGER NOT NULL DEFAULT 0,
    booking_window_min_notice INTEGER NOT NULL DEFAULT 0,
    booking_window_max_advance INTEGER NOT NULL DEFAULT 365,
    arrival_check_in_days TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]',
    arrival_check_out_days TEXT NOT NULL DEFAULT '["monday","tuesday","wednesday","thursday","friday","saturday","sunday"]',
    organisation_id TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS listings_by_host ON listings (host_id, created_at);
  CREATE TABLE IF NOT EXISTS listing_seasons (
    listing_id TEXT NOT NULL,
    from_night TEXT NOT NULL,
    to_night TEXT NOT NULL,
    nightly_price INTEGER NOT NULL,
    PRIMARY KEY (listing_id, from_night)
  );
`;
