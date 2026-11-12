import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IDonationQueries } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationQueries';
import { DonationRecord } from '@Contexts/Sustainability/Domain/Donation/ReadModels';

import { SUSTAINABILITY_SCHEMA } from './SustainabilitySchema';
import { DonationRow, donationSnapshotOf } from './PostgresDonations';

/** What the readers of donations read, over the donations table. */
export class PostgresDonationQueries implements IDonationQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('sustainability', SUSTAINABILITY_SCHEMA);
  }

  async findRecord(id: string): Promise<DonationRecord | null> {
    const row = await this.database.get<DonationRow>('SELECT * FROM donations WHERE id = ?', id);
    return row ? record(donationSnapshotOf(row)) : null;
  }

  async listByAccount(accountId: string): Promise<DonationRecord[]> {
    const rows = await this.database.all<DonationRow>(
      'SELECT * FROM donations WHERE account_id = ? ORDER BY created_at DESC, seq DESC',
      accountId,
    );
    return rows.map(row => record(donationSnapshotOf(row)));
  }
}

function record(s: ReturnType<typeof donationSnapshotOf>): DonationRecord {
  return {
    id: s.id,
    accountId: s.accountId,
    amount: s.amount,
    bookingId: s.bookingId,
    public: s.public,
    name: s.name,
    status: s.status,
    fee: s.fee,
    createdAt: s.createdAt,
  };
}
