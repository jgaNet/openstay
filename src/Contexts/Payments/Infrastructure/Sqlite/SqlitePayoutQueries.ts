import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { IPayoutQueries } from '@Contexts/Payments/Application/Ports/IPayoutQueries';
import { PayoutView } from '@Contexts/Payments/Application/ReadModel/PayoutView';

type Row = { id: string; booking_id: string; amount: number; status: string; at: string };

/** What Payments reads of payouts, from the reader connection: committed rows only. Owed and pending both read as pending. */
export class SqlitePayoutQueries implements IPayoutQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async ofHost(hostId: string): Promise<PayoutView[]> {
    const rows = this.db.reader
      .prepare('SELECT id, booking_id, amount, status, at FROM payouts WHERE host_id = ? ORDER BY at DESC, rowid DESC')
      .all(hostId) as Row[];
    return rows.map(row => ({
      id: row.id,
      bookingIds: [row.booking_id],
      amount: Number(row.amount),
      status: row.status === 'paid' || row.status === 'failed' ? row.status : 'pending',
      at: row.at,
    }));
  }
}
