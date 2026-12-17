import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { HostDebtMovementKind, HostDebtView } from '@Contexts/Payments/Domain/HostDebt/HostDebtReadModels';
import { PayoutView } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';
import { IPayoutQueries } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutQueries';
import { HOST_DEBTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresHostDebts';
import { PAYOUTS_SCHEMA } from '@Contexts/Payments/Infrastructure/PostgresPayouts';

type PayoutViewRow = {
  id: string;
  amount: number;
  deducted: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed';
  requested_at: string;
};

/**
 * The payouts a host reads, from the one database: pending, paid and failed, the most recent first, each with the bookings it pays
 * (ADR 37, ADR 38, ADR 49).
 */
export class PostgresPayoutQueries implements IPayoutQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payouts', PAYOUTS_SCHEMA);
    database.declare('payouts', HOST_DEBTS_SCHEMA);
  }

  async findViewsByHost(hostId: string): Promise<PayoutView[]> {
    const rows = await this.database.all<PayoutViewRow>(
      `SELECT id, amount, deducted, currency, status, requested_at FROM payouts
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
      deducted: row.deducted,
      currency: row.currency,
      status: row.status,
      at: row.requested_at,
    }));
  }

  async findDebtsByHost(hostId: string): Promise<HostDebtView[]> {
    const debts = await this.database.all<{ id: string; currency: string; owed: number }>(
      'SELECT id, currency, owed FROM host_debts WHERE host_id = ? ORDER BY currency COLLATE "C" ASC',
      hostId,
    );
    if (debts.length === 0) return [];

    const placeholders = debts.map(() => '?').join(', ');
    const movements = await this.database.all<{
      debt_id: string;
      kind: HostDebtMovementKind;
      amount: number;
      booking_id: string | null;
      payout_id: string;
      at: string;
    }>(
      `SELECT debt_id, kind, amount, booking_id, payout_id, at FROM host_debt_movements
        WHERE debt_id IN (${placeholders}) ORDER BY seq DESC`,
      ...debts.map(debt => debt.id),
    );
    return debts.map(debt => ({
      currency: debt.currency,
      owed: debt.owed,
      movements: movements
        .filter(movement => movement.debt_id === debt.id)
        .map(movement => ({
          kind: movement.kind,
          amount: movement.amount,
          bookingId: movement.booking_id,
          payoutId: movement.payout_id,
          at: movement.at,
        })),
    }));
  }
}
