/**
 * The payouts' table, created with the application's database (Bootstrap/Fastify/database.ts). A booking has one payout, the
 * key the sweep opens it on: a second payout for a booking is a conflict, so the host is paid once for it. `provider_payout_id` is
 * the provider's, once it took the payout, and unique. `attempts` counts the requests the provider failed before the one in hand
 * (docs/adr/0035-payouts-once-per-booking.md).
 */
export const payoutSchema = `
  CREATE TABLE IF NOT EXISTS payouts (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    provider_account_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    provider_payout_id TEXT UNIQUE,
    attempts INTEGER NOT NULL DEFAULT 0,
    at TEXT NOT NULL,
    version INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, at);
`;
