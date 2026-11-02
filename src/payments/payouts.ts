import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { dateText } from '../dates';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { PaymentProvider } from './provider';

/** A payout's status: opening (asked, not yet answered with its id), pending (under way at the provider), paid, or failed. */
export type PayoutStatus = 'opening' | 'pending' | 'paid' | 'failed';

/**
 * A payout's status as its host lists it: `pending` (not yet said paid), `paid`, or `failed` (the provider could not pay it; the
 * booking is paid again by a payout listed beside it).
 */
export type ListedPayoutStatus = 'pending' | 'paid' | 'failed';

/**
 * A payout as its host lists it: its id, the bookings it pays (the one booking it is for), its amount in cents, its status, and
 * when it was made.
 */
export interface PayoutListing {
  id: string;
  bookingIds: string[];
  amount: number;
  status: ListedPayoutStatus;
  at: string;
}

/** A payout the provider reports: its own id, and the reference it was made with (the booking's id). */
export interface ProviderPayoutEvent {
  id: string;
  reference: string;
}

/** The paid payments the payouts are worked out from, with the host's payout account they are paid to. */
interface DueRow {
  booking_id: string;
  host_id: string;
  account_id: string;
  amount: number;
}

/**
 * The host payouts. A host is owed what its paid booking earned: the payment's amount (the booking's total), less the provider's
 * fee for it, less what was refunded of it. The tourist tax is part of the total, so it goes to the host with the rest.
 *
 * A booking is owed once its check-in date has begun (in UTC), so `send` pays a booking whose check-in day is today or earlier. A
 * booking cancelled after it was paid is owed what was not refunded of it; a lapsed one is owed nothing, its payment being refunded
 * in full. A booking is not paid while a refund of its payment is still open or under way at the provider, nor while what its
 * cancellation owes back is not yet refunded: the money is not the host's yet, so paying it now could pay more than is owed. The
 * host is paid only through its payout account once enabled at the provider; a host without one waits for it. A payment with a
 * dispute open is not paid while it is open, and one whose dispute was lost is never paid: its disputed amount is taken back
 * (see `movements`). A dispute won leaves the payment owed as before. A payout already made is not changed by a dispute.
 *
 * `send` opens a payout for each booking that is due and has no live payout (opening, pending or paid), in the same immediate
 * transaction that checks it, so a booking has at most one live payout, however many runs or servers ask. The payout is then asked
 * of the provider with its own id as the `Idempotency-Key`, and the provider's id is kept once it answers. So a payout asked but
 * never answered (a crash, say) is asked again with the same key, and the provider makes it once. A payout the provider reports
 * failed frees its booking: the next `send` opens a new payout for it.
 */
export class Payouts {
  constructor(
    private readonly database: DatabaseSync,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /** Opens and asks, as described on the class. Refusals are kept for the next run; nothing else is thrown past this. */
  async send(): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const asks = inTransaction(
      this.database,
      () => {
        const today = dateText(Date.now());
        const due = this.database
          .prepare(
            `SELECT b.id AS booking_id, b.host_id, pa.id AS account_id,
                    p.amount - p.fee - (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                                         WHERE r.payment_id = p.id AND r.status = 'succeeded') AS amount
               FROM payments p
               JOIN bookings b ON b.id = p.booking_id
               JOIN payout_accounts pa ON pa.host_id = b.host_id AND pa.status = 'enabled'
              WHERE p.status = 'succeeded'
                AND b.status IN ('confirmed', 'cancelled')
                AND b.check_in <= ?
                AND NOT EXISTS (SELECT 1 FROM payouts o WHERE o.booking_id = b.id AND o.status IN ('opening', 'pending', 'paid'))
                AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.status IN ('opening', 'pending'))
                AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.payment_id = p.id AND d.status IN ('open', 'lost'))
                AND (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                      WHERE r.payment_id = p.id AND r.status = 'succeeded' AND r.by_account IS NULL)
                    >= CASE WHEN b.status = 'cancelled' THEN MIN(COALESCE(b.refundable, 0), p.amount) ELSE 0 END
              ORDER BY p.rowid`,
          )
          .all(today) as unknown as DueRow[];
        const open = this.database.prepare(
          `INSERT INTO payouts (id, booking_id, host_id, account_id, provider_id, amount, status, created_at)
           VALUES (?, ?, ?, ?, NULL, ?, 'opening', ?)`,
        );
        const at = new Date().toISOString();
        for (const row of due) {
          if (row.amount > 0) {
            open.run(randomUUID(), row.booking_id, row.host_id, row.account_id, row.amount, at);
          }
        }
        return this.database
          .prepare(
            `SELECT id, booking_id, account_id, amount FROM payouts WHERE status = 'opening' ORDER BY created_at, rowid`,
          )
          .all() as unknown as { id: string; booking_id: string; account_id: string; amount: number }[];
      },
      'IMMEDIATE',
    );
    for (const ask of asks) {
      let answered: { id: string };
      try {
        answered = await this.provider.createPayout(ask.account_id, ask.amount, ask.booking_id, ask.id);
      } catch (error) {
        if (error instanceof Refusal) {
          continue;
        }
        throw error;
      }
      // The provider's answer is kept only while the payout is still opening: a webhook that already reported it is the later word.
      this.database
        .prepare("UPDATE payouts SET status = 'pending', provider_id = ? WHERE id = ? AND status = 'opening'")
        .run(answered.id, ask.id);
    }
  }

  /**
   * Applies the provider's report of a payout: `paid`, or `failed`. It reaches the live payout it is about: the one the provider's
   * id names, or, while OpenStay does not yet hold that id, the open payout of the booking the reference names. A payout not held,
   * or no longer live, changes nothing.
   */
  applyReport(report: ProviderPayoutEvent, outcome: 'paid' | 'failed', settledAt: string): void {
    inTransaction(
      this.database,
      () => {
        const held = this.database
          .prepare(
            `SELECT id FROM payouts
              WHERE status IN ('opening', 'pending')
                AND (provider_id = ?
                     OR (provider_id IS NULL AND booking_id = ?
                         AND NOT EXISTS (SELECT 1 FROM payouts WHERE provider_id = ?)))`,
          )
          .all(report.id, report.reference, report.id) as unknown as { id: string }[];
        const settle = this.database.prepare(
          'UPDATE payouts SET status = ?, provider_id = ?, settled_at = ? WHERE id = ?',
        );
        for (const payout of held) {
          settle.run(outcome, report.id, settledAt, payout.id);
        }
      },
      'IMMEDIATE',
    );
  }

  /**
   * The payouts of a host, most recent first, as the host lists them. An opening payout is listed as pending. A failed payout is
   * listed as failed, beside the payout that pays its booking again, so the host sees both.
   */
  listOf(hostId: string): PayoutListing[] {
    const rows = this.database
      .prepare(
        `SELECT id, booking_id, amount, status, created_at FROM payouts
          WHERE host_id = ?
          ORDER BY created_at DESC, rowid DESC`,
      )
      .all(hostId) as unknown as {
      id: string;
      booking_id: string;
      amount: number;
      status: PayoutStatus;
      created_at: string;
    }[];
    return rows.map(row => ({
      id: row.id,
      bookingIds: [row.booking_id],
      amount: row.amount,
      status: row.status === 'opening' ? 'pending' : row.status,
      at: row.created_at,
    }));
  }
}
