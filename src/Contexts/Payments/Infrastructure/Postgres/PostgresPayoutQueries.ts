import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPayoutQueries } from '@Contexts/Payments/Application/Ports/IPayoutQueries';
import { PayoutView } from '@Contexts/Payments/Application/ReadModel/PayoutView';

type Row = { id: string; amount: number; status: string; at: string };

/** What Payments reads of payouts, from the reader connection: committed rows only. Owed and pending both read as pending. */
export class PostgresPayoutQueries implements IPayoutQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async ofHost(hostId: string): Promise<PayoutView[]> {
    const rows = (await this.db.reader.all(
      'SELECT id, amount, status, at FROM payouts WHERE host_id = ? ORDER BY at DESC, seq DESC',
      hostId,
    )) as Row[];
    const lines = (await this.db.reader.all(
      'SELECT payout_id, booking_id FROM payout_bookings WHERE payout_id IN (SELECT id FROM payouts WHERE host_id = ?) ORDER BY seq ASC',
      hostId,
    )) as { payout_id: string; booking_id: string }[];
    return rows.map(row => ({
      id: row.id,
      bookingIds: lines.filter(line => line.payout_id === row.id).map(line => line.booking_id),
      amount: Number(row.amount),
      status: row.status === 'paid' || row.status === 'failed' ? row.status : 'pending',
      at: row.at,
    }));
  }
}
