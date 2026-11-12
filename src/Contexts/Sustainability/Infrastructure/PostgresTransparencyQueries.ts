import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ITransparencyQueries } from '@Contexts/Sustainability/Domain/Transparency/Ports/ITransparencyQueries';

import { SUSTAINABILITY_SCHEMA } from './SustainabilitySchema';

/** The figures Sustainability keeps itself, read over its own tables: a month's running costs and the donations paid in a window. */
export class PostgresTransparencyQueries implements ITransparencyQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('sustainability', SUSTAINABILITY_SCHEMA);
  }

  async runningCostsOf(month: string): Promise<number> {
    const row = await this.database.get<{ amount: number }>('SELECT amount FROM running_costs WHERE month = ?', month);
    return row ? row.amount : 0;
  }

  async donationsPaidBetween(from: string, to: string): Promise<number> {
    const row = await this.database.get<{ total: string | number }>(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM donations WHERE status = 'paid' AND paid_at >= ? AND paid_at < ?",
      from,
      to,
    );
    return row ? Number(row.total) : 0;
  }
}
