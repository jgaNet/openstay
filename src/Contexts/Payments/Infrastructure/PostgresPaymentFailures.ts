import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPaymentFailures } from '@Contexts/Payments/Application/Ports/IPaymentFailures';

/** The payments at the provider that failed, one line each, with the moment Port Ouvert learned of it (feature 99). */
export const PAYMENT_FAILURES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payment_failures (
    fact TEXT PRIMARY KEY,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS payment_failures_by_at ON payment_failures (at);
`;

export class PostgresPaymentFailures implements IPaymentFailures {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PAYMENT_FAILURES_SCHEMA);
  }

  async record({ fact, at }: { fact: string; at: string }): Promise<void> {
    await this.database.run(
      'INSERT INTO payment_failures (fact, at) VALUES (?, ?) ON CONFLICT (fact) DO NOTHING',
      fact,
      at,
    );
  }
}
