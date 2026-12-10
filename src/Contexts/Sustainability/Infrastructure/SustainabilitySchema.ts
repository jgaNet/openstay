/**
 * The Sustainability tables (feature 80), the monthly donations (ADR 139), and the running costs of each month (feature 82). A monthly
 * donation keeps the provider's charges it received as a JSON array, so a charge counts once; each month is a row of `donations` that
 * names it in `monthly_donation_id`. A donation is one row, kept with its status and its fee; `is_public` is 0 or 1, and `name` is null
 * unless the donation is public. A donation is never a booking's money: nothing in the booking tables refers to it.
 */
export const SUSTAINABILITY_SCHEMA = `
  CREATE TABLE IF NOT EXISTS donations (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    booking_id TEXT,
    is_public INTEGER NOT NULL,
    name TEXT,
    status TEXT NOT NULL,
    fee INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE donations ADD COLUMN IF NOT EXISTS paid_at TEXT;
  ALTER TABLE donations ADD COLUMN IF NOT EXISTS monthly_donation_id TEXT;
  CREATE INDEX IF NOT EXISTS donations_by_account ON donations (account_id, created_at, seq);
  CREATE INDEX IF NOT EXISTS donations_paid_public ON donations (status, is_public, paid_at);
  CREATE TABLE IF NOT EXISTS monthly_donations (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    account_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    is_public INTEGER NOT NULL,
    name TEXT,
    status TEXT NOT NULL,
    charges_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    ended_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS monthly_donations_by_account ON monthly_donations (account_id, created_at, seq);
  CREATE TABLE IF NOT EXISTS running_costs (
    id TEXT PRIMARY KEY,
    month TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL,
    version INTEGER NOT NULL
  );
`;
