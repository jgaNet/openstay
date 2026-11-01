/** The accounts' tables, created with the application's database (Bootstrap/Fastify/database.ts). */
export const accountsSchema = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    roles TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;
