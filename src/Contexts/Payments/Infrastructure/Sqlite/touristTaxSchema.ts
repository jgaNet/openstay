/**
 * The tourist tax ledger's table, created with the application's database (Bootstrap/Fastify/database.ts). A line is written once, from
 * the fact it names: `tax:<payment>` for the tax a payment collected, `tax-refund:<refund>` for the tax a refund gave back. The read
 * model is a sum per city over the check-in's month (docs/adr/0040-tourist-tax-collected.md).
 */
export const touristTaxSchema = `
  CREATE TABLE IF NOT EXISTS tourist_tax_lines (
    id TEXT PRIMARY KEY,
    host_id TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    city TEXT NOT NULL,
    check_in TEXT NOT NULL,
    amount INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS tourist_tax_lines_by_host ON tourist_tax_lines (host_id, check_in);
`;
