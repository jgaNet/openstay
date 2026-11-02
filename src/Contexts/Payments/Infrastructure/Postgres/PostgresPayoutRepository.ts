import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Payout, PayoutSnapshot, PayoutStatus } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

type Row = {
  id: string;
  booking_id: string;
  host_id: string;
  provider_account_id: string;
  amount: number;
  status: PayoutStatus;
  provider_payout_id: string | null;
  attempts: number;
  at: string;
  version: number;
};

const COLUMNS =
  'id, booking_id, host_id, provider_account_id, amount, status, provider_payout_id, attempts, at, version';

/**
 * Payouts in the application's database. A booking has one live payout (unique among the payouts not failed, so a second live one is a
 * conflict), and changed with `UPDATE ... WHERE version = ?`, so a save on a stale version is a conflict too.
 */
export class PostgresPayoutRepository implements IPayoutRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findLiveByBooking(bookingId: string): Promise<Payout | undefined> {
    const row = (await this.db.writer.get(
      `SELECT ${COLUMNS} FROM payouts WHERE booking_id = ? AND status != ?`,
      bookingId,
      PayoutStatus.FAILED,
    )) as Row | undefined;
    return row ? Payout.fromSnapshot(toSnapshot(row)) : undefined;
  }

  async countFailedByBooking(bookingId: string): Promise<number> {
    const row = (await this.db.writer.get(
      'SELECT COUNT(*) AS n FROM payouts WHERE booking_id = ? AND status = ?',
      bookingId,
      PayoutStatus.FAILED,
    )) as { n: number };
    return Number(row.n);
  }

  async findOwed(): Promise<Payout[]> {
    const rows = (await this.db.writer.all(
      `SELECT ${COLUMNS} FROM payouts WHERE status = ? ORDER BY seq ASC`,
      PayoutStatus.OWED,
    )) as Row[];
    return rows.map(row => Payout.fromSnapshot(toSnapshot(row)));
  }

  async save(payout: Payout): Promise<IResult<unknown>> {
    const s = payout.toSnapshot();
    try {
      if (s.version === 0) {
        await this.db.writer.run(
          `INSERT INTO payouts (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          s.id,
          s.bookingId,
          s.hostId,
          s.providerAccountId,
          s.amount,
          s.status,
          s.providerPayoutId,
          s.attempts,
          s.at,
          1,
        );
      } else {
        const { changes } = await this.db.writer.run(
          'UPDATE payouts SET status = ?, provider_payout_id = ?, attempts = ?, version = ? WHERE id = ? AND version = ?',
          s.status,
          s.providerPayoutId,
          s.attempts,
          s.version + 1,
          s.id,
          s.version,
        );
        if (Number(changes) === 0) return conflict(s.id);
      }
      return Result.ok();
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict(s.id);
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: Row): PayoutSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    hostId: row.host_id,
    providerAccountId: row.provider_account_id,
    amount: Number(row.amount),
    status: row.status,
    providerPayoutId: row.provider_payout_id,
    attempts: Number(row.attempts),
    at: row.at,
    version: Number(row.version),
  };
}

function conflict(payoutId: string): IResult<unknown> {
  return Result.fail(
    new ConcurrencyConflictException('Payments', 'The payout changed since it was read', { payoutId }),
  );
}
