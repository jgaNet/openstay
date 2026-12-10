import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IDonationQueries } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationQueries';
import { DonationRecord, DonorView } from '@Contexts/Sustainability/Domain/Donation/ReadModels';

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

  async listPublicPaidDonors(from: string, to: string): Promise<DonorView[]> {
    const rows = await this.database.all<{ name: string; amount: number }>(
      `SELECT name, amount FROM donations
       WHERE is_public = 1 AND status = 'paid' AND paid_at >= ? AND paid_at < ?
       ORDER BY amount DESC, paid_at ASC, seq ASC`,
      from,
      to,
    );
    return rows.map(row => ({ name: row.name, amount: row.amount }));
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
    monthlyDonationId: s.monthlyDonationId,
  };
}
