import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { isUniqueViolation, type PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Payout, PayoutStatus } from '@Contexts/Payments/Domain/Payout/Payout';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

type Row = {
  id: string;
  reference: string;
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
  'id, reference, host_id, provider_account_id, amount, status, provider_payout_id, attempts, at, version';

/**
 * Payouts in the application's database. A booking is in one live payout at most (unique among the bookings of payouts not failed, so a
 * second live one is a conflict), and a payout is changed with `UPDATE ... WHERE version = ?`, so a save on a stale version is a
 * conflict too. A payout that failed releases its bookings.
 */
export class PostgresPayoutRepository implements IPayoutRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findLiveByBooking(bookingId: string): Promise<Payout | undefined> {
    const row = (await this.db.writer.get(
      `SELECT ${COLUMNS} FROM payouts WHERE status != ? AND id IN (SELECT payout_id FROM payout_bookings WHERE booking_id = ? AND live = 1)`,
      PayoutStatus.FAILED,
      bookingId,
    )) as Row | undefined;
    return row ? this.rebuild(row) : undefined;
  }

  async findLiveByReference(reference: string): Promise<Payout | undefined> {
    const row = (await this.db.writer.get(
      `SELECT ${COLUMNS} FROM payouts WHERE reference = ? AND status != ?`,
      reference,
      PayoutStatus.FAILED,
    )) as Row | undefined;
    return row ? this.rebuild(row) : undefined;
  }

  async countFailedByBooking(bookingId: string): Promise<number> {
    const row = (await this.db.writer.get(
      'SELECT COUNT(*) AS n FROM payout_bookings WHERE booking_id = ? AND live = 0',
      bookingId,
    )) as { n: number };
    return Number(row.n);
  }

  async findOwed(): Promise<Payout[]> {
    const rows = (await this.db.writer.all(
      `SELECT ${COLUMNS} FROM payouts WHERE status = ? ORDER BY seq ASC`,
      PayoutStatus.OWED,
    )) as Row[];
    return Promise.all(rows.map(row => this.rebuild(row)));
  }

  async save(payout: Payout): Promise<IResult<unknown>> {
    const s = payout.toSnapshot();
    try {
      if (s.version === 0) {
        await this.db.writer.run(
          `INSERT INTO payouts (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          s.id,
          s.reference,
          s.hostId,
          s.providerAccountId,
          s.amount,
          s.status,
          s.providerPayoutId,
          s.attempts,
          s.at,
          1,
        );
        for (const line of s.bookings) {
          await this.db.writer.run(
            'INSERT INTO payout_bookings (payout_id, booking_id, amount, live) VALUES (?, ?, ?, 1)',
            s.id,
            line.bookingId,
            line.amount,
          );
        }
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
        if (s.status === PayoutStatus.FAILED) {
          await this.db.writer.run('UPDATE payout_bookings SET live = 0 WHERE payout_id = ?', s.id);
        }
      }
      return Result.ok();
    } catch (error) {
      if (isUniqueViolation(error)) return conflict(s.id);
      return Result.fail(error);
    }
  }

  private async rebuild(row: Row): Promise<Payout> {
    const lines = (await this.db.writer.all(
      'SELECT booking_id, amount FROM payout_bookings WHERE payout_id = ? ORDER BY seq ASC',
      row.id,
    )) as { booking_id: string; amount: number }[];
    return Payout.fromSnapshot({
      id: row.id,
      reference: row.reference,
      bookings: lines.map(line => ({ bookingId: line.booking_id, amount: Number(line.amount) })),
      hostId: row.host_id,
      providerAccountId: row.provider_account_id,
      amount: Number(row.amount),
      status: row.status,
      providerPayoutId: row.provider_payout_id,
      attempts: Number(row.attempts),
      at: row.at,
      version: Number(row.version),
    });
  }
}

function conflict(payoutId: string): IResult<unknown> {
  return Result.fail(
    new ConcurrencyConflictException('Payments', 'The payout changed since it was read', { payoutId }),
  );
}
