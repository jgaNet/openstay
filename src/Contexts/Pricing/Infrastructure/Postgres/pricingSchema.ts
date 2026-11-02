/**
 * The pricing context's tables, created with the application's database (Bootstrap/Fastify/database.ts, one schema per
 * context: docs/adr/0042-postgresql-one-database-a-schema-per-context.md). One row per listing, holding its prices; the
 * extra-guest fee and the last-minute discount are empty (NULL) until their host sets them
 * (docs/adr/0043-the-extra-guest-fee.md, docs/adr/0044-the-last-minute-discount.md).
 */
export const pricingSchema = `
  CREATE TABLE IF NOT EXISTS listing_prices (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    version BIGINT NOT NULL,
    extra_from_guests BIGINT,
    extra_per_guest_per_night BIGINT
  );
  ALTER TABLE listing_prices ADD COLUMN IF NOT EXISTS last_minute_within_days BIGINT;
  ALTER TABLE listing_prices ADD COLUMN IF NOT EXISTS last_minute_percent BIGINT;
`;
