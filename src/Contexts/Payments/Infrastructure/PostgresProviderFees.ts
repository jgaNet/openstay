import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IProviderFeeLedger, ProviderSuccess } from '@Contexts/Payments/Application/Ports/IProviderFeeLedger';
import { IProviderFeeQueries } from '@Contexts/Payments/Domain/ProviderFee/Ports/IProviderFeeQueries';

/**
 * The payments through the provider that succeeded, one line each, with the moment Port Ouvert learned of it (features 82 and 83, ADR 83 and
 * ADR 84). `amount` is the provider's fee (feature 82's name for it); `took` is what the provider took, and `kind` says whether it was a
 * booking's or a donation's. The columns after the first three are added with IF NOT EXISTS: a line written before feature 83 has no kind
 * or took, counts in the fee total of feature 82 and in no month of the payment costs. It is kept apart from the statement, which keeps
 * the provider's own times (ADR 39): a month counts a payment when Port Ouvert heard of it.
 */
export const PROVIDER_FEES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS provider_fees (
    fact TEXT PRIMARY KEY,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS provider_fees_by_at ON provider_fees (at);
  ALTER TABLE provider_fees ADD COLUMN IF NOT EXISTS kind TEXT;
  ALTER TABLE provider_fees ADD COLUMN IF NOT EXISTS took INTEGER;
  ALTER TABLE provider_fees ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  ALTER TABLE provider_fees ADD COLUMN IF NOT EXISTS card_fee INTEGER NOT NULL DEFAULT 0;
`;

export class PostgresProviderFees implements IProviderFeeLedger, IProviderFeeQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PROVIDER_FEES_SCHEMA);
  }

  async record({ fact, kind, took, fee, currency = 'EUR', cardFee = 0, at }: ProviderSuccess): Promise<void> {
    await this.database.run(
      'INSERT INTO provider_fees (fact, amount, at, kind, took, currency, card_fee) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (fact) DO NOTHING',
      fact,
      fee,
      at,
      kind,
      took,
      currency,
      cardFee,
    );
  }

  async totalBetween(from: string, to: string): Promise<number> {
    const row = await this.database.get<{ total: string | number }>(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM provider_fees WHERE at >= ? AND at < ? AND currency = 'EUR'",
      from,
      to,
    );
    return row ? Number(row.total) : 0;
  }

  async otherTotalsBetween(from: string, to: string): Promise<{ currency: string; amount: number }[]> {
    const rows = await this.database.all<{ currency: string; amount: string | number }>(
      `SELECT currency, SUM(amount) AS amount FROM provider_fees
        WHERE at >= ? AND at < ? AND currency <> 'EUR'
        GROUP BY currency HAVING SUM(amount) <> 0
        ORDER BY currency COLLATE "C" ASC`,
      from,
      to,
    );
    return rows.map(row => ({ currency: row.currency, amount: Number(row.amount) }));
  }
}
