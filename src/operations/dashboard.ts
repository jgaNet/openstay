import { clockNow } from '../clock';
import type { Database } from '../database';
import { dateText } from '../dates';
import { ALL_REPORTS } from '../moderation/moderation';
import { OWED_CONDITIONS } from '../payments/payouts';
import { PayoutPause } from '../payments/payout-pause';

/** The counts the operations dashboard shows an administrator (request 99), each as it is at the moment it is read. */
export interface OperationsCounts {
  /** The bookings made today (UTC), whatever their status since: confirmed at once or requested. */
  bookingsToday: number;
  /** The payments that failed today by a `payment.failed` webhook received today. Each payment counts once. */
  failedPaymentsToday: number;
  /** The bookings owed a payout that wait because their host has no enabled payout account, or their payment is disputed. */
  heldPayouts: number;
  /** The reports not yet closed, of every kind: listing, message and review. */
  openReports: number;
  /** The claims waiting for a decision: `open` and `answered`. */
  openClaims: number;
  /** The support tickets whose status is `open`: opened, or replied to by their user, and not answered since. */
  unansweredTickets: number;
}

/**
 * The operations dashboard (request 99). Every count is derived from what is stored at the moment it is read, so a read changes
 * nothing. "Today" is the server's date in UTC, moved by `CLOCK_OFFSET_DAYS` (see `clockNow`).
 *
 * A held payout is a booking owed a payout (the test `Payouts.send` makes, see `OWED_CONDITIONS`) whose host has no enabled
 * payout account, or whose payment has a dispute open. A booking that waits only for its host's weekday is not held.
 *
 * While the payouts are paused (request 100) every booking owed a payout is held, whatever its host's account or disputes: a booking
 * owed one whose dispute was lost is never paid, so it is not counted.
 */
export class OperationsDashboard {
  constructor(
    private readonly database: Database,
    private readonly pauses: PayoutPause,
  ) {}

  /** The six counts, read now. */
  async counts(): Promise<OperationsCounts> {
    const today = dateText(clockNow());
    return {
      bookingsToday: await this.count('SELECT COUNT(*) AS n FROM bookings WHERE substr(created_at, 1, 10) = ?', today),
      failedPaymentsToday: await this.count(
        `SELECT COUNT(*) AS n FROM payments
          WHERE status = 'failed' AND failed_at IS NOT NULL AND substr(failed_at, 1, 10) = ?`,
        today,
      ),
      heldPayouts: await this.heldPayouts(today),
      openReports: await this.count(`SELECT COUNT(*) AS n FROM ${ALL_REPORTS} r WHERE r.closed_at IS NULL`),
      openClaims: await this.count("SELECT COUNT(*) AS n FROM booking_claims WHERE status IN ('open', 'answered')"),
      unansweredTickets: await this.count("SELECT COUNT(*) AS n FROM support_tickets WHERE status = 'open'"),
    };
  }

  /** The bookings held back from a payout, as the pause and the host's account and disputes make them (see the class). */
  private async heldPayouts(today: string): Promise<number> {
    if (await this.pauses.isPaused()) {
      return this.count(
        `SELECT COUNT(DISTINCT b.id) AS n
           FROM payments p
           JOIN bookings b ON b.id = p.booking_id
          WHERE ${OWED_CONDITIONS}
            AND p.amount - p.fee - (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                                     WHERE r.payment_id = p.id AND r.status = 'succeeded') > 0
            AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.payment_id = p.id AND d.status = 'lost')`,
        today,
      );
    }
    return this.count(
      `SELECT COUNT(DISTINCT b.id) AS n
         FROM payments p
         JOIN bookings b ON b.id = p.booking_id
        WHERE ${OWED_CONDITIONS}
          AND p.amount - p.fee - (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                                   WHERE r.payment_id = p.id AND r.status = 'succeeded') > 0
          AND (NOT EXISTS (SELECT 1 FROM payout_accounts pa WHERE pa.host_id = b.host_id AND pa.status = 'enabled')
               OR EXISTS (SELECT 1 FROM disputes d WHERE d.payment_id = p.id AND d.status = 'open'))`,
      today,
    );
  }

  private async count(sql: string, ...params: unknown[]): Promise<number> {
    const row = await this.database.prepare(sql).get<{ n: number }>(...params);
    return row?.n ?? 0;
  }
}
