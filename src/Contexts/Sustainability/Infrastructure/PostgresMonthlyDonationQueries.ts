import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IMonthlyDonationQueries } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationQueries';
import { MonthlyDonationRecord } from '@Contexts/Sustainability/Domain/MonthlyDonation/ReadModels';

import { SUSTAINABILITY_SCHEMA } from './SustainabilitySchema';
import { MonthlyDonationRow, monthlyDonationSnapshotOf } from './PostgresMonthlyDonations';

/** What the readers of monthly donations read, over the monthly donations table. */
export class PostgresMonthlyDonationQueries implements IMonthlyDonationQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('sustainability', SUSTAINABILITY_SCHEMA);
  }

  async findRecord(id: string): Promise<MonthlyDonationRecord | null> {
    const row = await this.database.get<MonthlyDonationRow>('SELECT * FROM monthly_donations WHERE id = ?', id);
    return row ? record(row) : null;
  }

  async listByAccount(accountId: string): Promise<MonthlyDonationRecord[]> {
    const rows = await this.database.all<MonthlyDonationRow>(
      'SELECT * FROM monthly_donations WHERE account_id = ? ORDER BY created_at DESC, seq DESC',
      accountId,
    );
    return rows.map(record);
  }
}

function record(row: MonthlyDonationRow): MonthlyDonationRecord {
  const s = monthlyDonationSnapshotOf(row);
  return {
    id: s.id,
    accountId: s.accountId,
    amount: s.amount,
    public: s.public,
    name: s.name,
    status: s.status,
    monthsPaid: s.charges.length,
    createdAt: s.createdAt,
    endedAt: s.endedAt,
  };
}
