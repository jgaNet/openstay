import type { Database } from '../database';

/**
 * A payout the provider opened for one booking: `pending` until the provider says `paid` or `failed`, and both are final.
 * `amount` is in cents, as the provider gave it back.
 */
export interface Payout {
  readonly id: string;
  readonly bookingId: string;
  readonly hostId: string;
  readonly accountId: string;
  readonly amount: number;
  readonly status: 'pending' | 'paid' | 'failed';
  readonly createdAt: string;
}

/**
 * A booking that may be paid out: its stay is confirmed or cancelled, it was paid, and its host's payout account is enabled.
 * Nothing is known of its refunds here, nor of its check-in date against the time (see the payout job). `fee` is the
 * provider's fee for its payment, and `attempts` the payouts kept for it, the failed ones too.
 */
export interface PayoutCandidate {
  readonly bookingId: string;
  readonly hostId: string;
  readonly accountId: string;
  readonly checkIn: string;
  readonly total: number;
  readonly fee: number;
  readonly attempts: number;
}

interface CandidateRow {
  booking_id: string;
  host_id: string;
  account_id: string;
  check_in: string;
  total: number;
  fee: number;
  attempts: number;
}

interface PayoutRow {
  id: string;
  booking_id: string;
  host_id: string;
  account_id: string;
  amount: number;
  status: Payout['status'];
  created_at: string;
}

function toPayout(row: PayoutRow): Payout {
  return {
    id: row.id,
    bookingId: row.booking_id,
    hostId: row.host_id,
    accountId: row.account_id,
    amount: row.amount,
    status: row.status,
    createdAt: row.created_at,
  };
}

/** Reads and writes payouts in the database. */
export class PayoutStore {
  constructor(private readonly db: Database) {}

  /**
   * The bookings that may be paid out, the oldest first: confirmed or cancelled, paid at least once, of a host whose payout
   * account is enabled, and with no payout of theirs pending or paid. A lapsed booking is never one: its payment is refunded
   * in full. Nor is one with a dispute open, which is held until it closes, or one with a dispute lost, which is paid nothing
   * more: a dispute won leaves it one as before.
   */
  async candidates(): Promise<PayoutCandidate[]> {
    const rows = await this.db.all<CandidateRow>(
      `SELECT bookings.id AS booking_id, bookings.host_id, payout_accounts.id AS account_id, bookings.check_in,
           bookings.total,
           COALESCE((SELECT SUM(payments.fee) FROM payments
             WHERE payments.booking_id = bookings.id AND payments.status = 'succeeded'), 0) AS fee,
           (SELECT COUNT(*) FROM payouts WHERE payouts.booking_id = bookings.id) AS attempts
         FROM bookings
         JOIN payout_accounts ON payout_accounts.host_id = bookings.host_id AND payout_accounts.status = 'enabled'
         WHERE bookings.status IN ('confirmed', 'cancelled')
           AND EXISTS (SELECT 1 FROM payments WHERE payments.booking_id = bookings.id AND payments.status = 'succeeded')
           AND NOT EXISTS (SELECT 1 FROM payouts WHERE payouts.booking_id = bookings.id AND payouts.status IN ('pending', 'paid'))
           AND NOT EXISTS (SELECT 1 FROM disputes WHERE disputes.booking_id = bookings.id AND disputes.status IN ('open', 'lost'))
         ORDER BY bookings.seq`,
    );
    return rows.map(row => ({
      bookingId: row.booking_id,
      hostId: row.host_id,
      accountId: row.account_id,
      checkIn: row.check_in,
      total: row.total,
      fee: row.fee,
      attempts: row.attempts,
    }));
  }

  /** Keeps a payout the provider opened, as pending. A payout kept already, by its id, is kept as it is. */
  async keep(payout: Payout): Promise<void> {
    await this.db.run(
      "INSERT INTO payouts (id, booking_id, host_id, account_id, amount, status, created_at) VALUES ($1, $2, $3, $4, $5, 'pending', $6) ON CONFLICT DO NOTHING",
      [payout.id, payout.bookingId, payout.hostId, payout.accountId, payout.amount, payout.createdAt],
    );
  }

  /**
   * The provider says the payout is paid, at `at`, when its webhook was handled. Only a pending payout can be: an unknown
   * one changes nothing.
   */
  async markPaid(id: string, at: string): Promise<void> {
    await this.db.run("UPDATE payouts SET status = 'paid', paid_at = $1 WHERE id = $2 AND status = 'pending'", [
      at,
      id,
    ]);
  }

  /** The provider says the payout failed. Only a pending payout can fail: an unknown one changes nothing. */
  async markFailed(id: string): Promise<void> {
    await this.db.run("UPDATE payouts SET status = 'failed' WHERE id = $1 AND status = 'pending'", [id]);
  }

  /**
   * The payouts of a host, the most recent first, failed ones included: a failed payout is owed again and paid by the one
   * that replaces it, which is listed too, so the host sees both and only the replacement can read paid.
   */
  async forHost(hostId: string): Promise<Payout[]> {
    const rows = await this.db.all<PayoutRow>(
      'SELECT * FROM payouts WHERE host_id = $1 ORDER BY created_at DESC, seq DESC',
      [hostId],
    );
    return rows.map(toPayout);
  }
}
