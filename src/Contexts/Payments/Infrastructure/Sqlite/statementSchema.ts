/**
 * The statement's table, created with the application's database (Bootstrap/Fastify/database.ts). A line is written once, from the
 * fact it names: its id is the fact (`charge:`, `fee:`, `refund:`, `payout:` and the fact's id), so the table holds one line per fact
 * and the read model is a sum and a sort over it (docs/adr/0037-the-host-statement.md).
 */
export const statementSchema = `
  CREATE TABLE IF NOT EXISTS statement_lines (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS statement_lines_by_host ON statement_lines (host_id, at);
`;
