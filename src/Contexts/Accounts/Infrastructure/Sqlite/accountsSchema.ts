/** The accounts' tables, created with the application's database (Bootstrap/Fastify/database.ts). */
export const accountsSchema = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    roles TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS organisations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS organisations_by_owner ON organisations (owner_id, created_at);
  CREATE TABLE IF NOT EXISTS organisation_listings (
    listing_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS organisation_listings_by_organisation ON organisation_listings (organisation_id);
  CREATE TABLE IF NOT EXISTS organisation_members (
    organisation_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    permission TEXT NOT NULL,
    PRIMARY KEY (organisation_id, account_id)
  );
  CREATE INDEX IF NOT EXISTS organisation_members_by_account ON organisation_members (account_id);
`;
