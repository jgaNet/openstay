/**
 * The payout accounts' table, created with the application's database (Bootstrap/Fastify/database.ts). A host has one
 * account, and the provider's account is one host's: both are unique, so a second opening is a conflict.
 */
export const payoutAccountSchema = `
  CREATE TABLE IF NOT EXISTS payout_accounts (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL UNIQUE,
    provider_account_id TEXT NOT NULL UNIQUE,
    onboarding_url TEXT NOT NULL,
    status TEXT NOT NULL,
    status_at REAL,
    version INTEGER NOT NULL
  );
`;
