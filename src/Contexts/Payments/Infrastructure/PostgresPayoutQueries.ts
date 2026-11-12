import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PayoutView } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';
import { IPayoutQueries } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutQueries';

type PayoutViewRow = {
  id: string;
  amount: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed';
  requested_at: string;
};

/**
 * The payouts a host reads, from the one database: pending, paid and failed, the most recent first, each with the bookings it pays
 * (ADR 37, ADR 38, ADR 49).
 */
export class PostgresPayoutQueries implements IPayoutQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findViewsByHost(hostId: string): Promise<PayoutView[]> {
    const rows = await this.database.all<PayoutViewRow>(
      `SELECT id, amount, currency, status, requested_at FROM payouts
        WHERE host_id = ? AND status IN ('pending', 'paid', 'failed')
        ORDER BY requested_at COLLATE "C" DESC NULLS LAST, seq DESC`,
      hostId,
    );
    if (rows.length === 0) return [];

    const placeholders = rows.map(() => '?').join(', ');
    const bookings = await this.database.all<{ payout_id: string; booking_id: string }>(
      `SELECT payout_id, booking_id FROM payout_bookings WHERE payout_id IN (${placeholders}) ORDER BY seq ASC`,
      ...rows.map(row => row.id),
    );
    return rows.map(row => ({
      id: row.id,
      bookingIds: bookings.filter(booking => booking.payout_id === row.id).map(booking => booking.booking_id),
      amount: row.amount,
      currency: row.currency,
      status: row.status,
      at: row.requested_at,
    }));
  }
}
