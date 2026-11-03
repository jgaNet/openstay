import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { PayoutView } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';
import { IPayoutQueries } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutQueries';

type PayoutViewRow = {
  id: string;
  booking_id: string;
  amount: number;
  status: 'pending' | 'paid' | 'failed';
  requested_at: string;
};

/** The payouts a host reads, from the one database: pending, paid and failed, the most recent first (ADR 37, ADR 38). */
export class SqlitePayoutQueries implements IPayoutQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findViewsByHost(hostId: string): Promise<PayoutView[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT id, booking_id, amount, status, requested_at FROM payouts
          WHERE host_id = ? AND status IN ('pending', 'paid', 'failed')
          ORDER BY requested_at DESC, seq DESC`,
      )
      .all(hostId) as PayoutViewRow[];
    return rows.map(row => ({
      id: row.id,
      bookingIds: [row.booking_id],
      amount: row.amount,
      status: row.status,
      at: row.requested_at,
    }));
  }
}
