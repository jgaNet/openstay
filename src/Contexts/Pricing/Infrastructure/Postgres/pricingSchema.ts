/**
 * The pricing context's tables, created with the application's database (Bootstrap/Fastify/database.ts, one schema per
 * context: docs/adr/0042-postgresql-one-database-a-schema-per-context.md). One row per listing, holding its prices; the
 * extra-guest fee is empty (NULL) until its host sets one (docs/adr/0043-the-extra-guest-fee.md).
 */
export const pricingSchema = `
  CREATE TABLE IF NOT EXISTS listing_prices (
    id TEXT PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    version BIGINT NOT NULL,
    extra_from_guests BIGINT,
    extra_per_guest_per_night BIGINT
  );
`;
