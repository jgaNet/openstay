import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IProviderFeeLedger } from '@Contexts/Payments/Application/Ports/IProviderFeeLedger';
import { IProviderFeeQueries } from '@Contexts/Payments/Domain/ProviderFee/Ports/IProviderFeeQueries';

/**
 * The provider's fees, one line per payment that succeeded, with the moment OpenStay learned of it (feature 82, ADR 83). It is kept apart
 * from the statement, which keeps the provider's own times (ADR 39): a month counts a fee when OpenStay heard of it.
 */
export const PROVIDER_FEES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS provider_fees (
    fact TEXT PRIMARY KEY,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS provider_fees_by_at ON provider_fees (at);
`;

export class PostgresProviderFees implements IProviderFeeLedger, IProviderFeeQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PROVIDER_FEES_SCHEMA);
  }

  async record(fact: string, fee: number, at: string): Promise<void> {
    await this.database.run(
      'INSERT INTO provider_fees (fact, amount, at) VALUES (?, ?, ?) ON CONFLICT (fact) DO NOTHING',
      fact,
      fee,
      at,
    );
  }

  async totalBetween(from: string, to: string): Promise<number> {
    const row = await this.database.get<{ total: string | number }>(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM provider_fees WHERE at >= ? AND at < ?',
      from,
      to,
    );
    return row ? Number(row.total) : 0;
  }
}
