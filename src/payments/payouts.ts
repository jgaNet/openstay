import { clockNow, clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { dateText } from '../dates';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { PaymentProvider } from './provider';
import { weekdayOf } from './payout-schedule';
import { PAYOUT_ASK_LOCK, PayoutPause } from './payout-pause';
import { Currency, currencyOf } from '../listings/currencies';

/** A payout's status: opening (asked, not yet answered with its id), pending (under way at the provider), paid, or failed. */
export type PayoutStatus = 'opening' | 'pending' | 'paid' | 'failed';

/**
 * A payout's status as its host lists it: `pending` (not yet said paid), `paid`, or `failed` (the provider could not pay it; the
 * bookings are paid again by a payout listed beside it).
 */
export type ListedPayoutStatus = 'pending' | 'paid' | 'failed';

/**
 * A payout as its host lists it: its id, the bookings it pays (one, for a daily payout; several, for a weekly one), its amount in
 * cents, its status, and when it was made.
 */
export interface PayoutListing {
  id: string;
  bookingIds: string[];
  amount: number;
  /** The payout's currency: the bookings' it pays, which are all in one (request 87). */
  currency: Currency;
  status: ListedPayoutStatus;
  at: string;
}

/** A payout the provider reports: its own id, and the reference it was made with (a booking's id, or the payout's own id). */
export interface ProviderPayoutEvent {
  id: string;
  reference: string;
}

/** A paid booking the payouts are worked out from, with the host's payout account it is paid to and the host's schedule. */
interface DueRow {
  booking_id: string;
  host_id: string;
  account_id: string;
  schedule: 'daily' | 'weekly';
  currency: string;
  amount: number;
}

/** The bookings one payout pays, to one host's account, all in one currency. */
interface PayoutPlan {
  hostId: string;
  accountId: string;
  currency: string;
  weekly: boolean;
  bookings: DueRow[];
}

/**
 * The conditions a paid booking's payment meets to be owed what is left of it (request 33), with `?` the date (UTC) a booking's check-in
 * must have begun by. `Payouts.send` adds the host's schedule and its disputes to them; the operations dashboard (request 99) reads the
 * same conditions, adding the host's payout account and the disputes that hold a booking back.
 */
export const OWED_CONDITIONS = `p.status = 'succeeded'
                AND b.status IN ('confirmed', 'cancelled')
                AND b.check_in <= ?
                AND NOT EXISTS (SELECT 1 FROM payout_bookings pb JOIN payouts o ON o.id = pb.payout_id
                                 WHERE pb.booking_id = b.id AND o.status IN ('opening', 'pending', 'paid'))
                AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.status IN ('opening', 'pending'))
                AND (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                      WHERE r.payment_id = p.id AND r.status = 'succeeded' AND r.by_account IS NULL)
                    >= CASE WHEN b.status = 'cancelled' THEN LEAST(COALESCE(b.refundable, 0), p.amount) ELSE 0 END`;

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
 * How a host is paid is its schedule (see `PayoutSchedules`). A daily host is paid each booking on its own, by a payout of that
 * booking, referenced by the booking's id. A weekly host is paid on its weekday (in UTC) only: the bookings due to it at that time
 * are paid together, in one payout, referenced by its own id, or by the booking's id when there is only one. A weekly payout is in one
 * currency (request 87), and a weekly host has at most one payout a day in each, so a booking that falls due after that day's payout
 * in its currency is paid on the host's next weekday. On other days a
 * weekly host is paid nothing new; a payout asked on an earlier day and still opening is asked again, as below.
 *
 * `send` opens a payout for what is due and has no live payout (opening, pending or paid), in the same transaction that checks it,
 * so a booking has at most one live payout, however many runs or servers ask. The payout is then asked of the provider with its
 * own id as the `Idempotency-Key`, and the provider's id is kept once it answers. So a payout asked but never answered (a crash,
 * say) is asked again with the same key, and the provider makes it once. A payout the provider reports failed frees its bookings:
 * the next `send` opens a new payout for them.
 *
 * While the payouts are paused (see `PayoutPause`) `send` opens and asks nothing, and each ask checks the pause under a lock a pause
 * takes exclusively, so no payout is sent once a pause is answered.
 */
export class Payouts {
  constructor(
    private readonly database: Database,
    private readonly provider: PaymentProvider | undefined,
    private readonly pauses: PayoutPause,
  ) {}

  /**
   * Opens and asks, as described on the class. Refusals are kept for the next run; nothing else is thrown past this. While the
   * payouts are paused (request 100) nothing is opened or asked: what is due waits for the resume.
   */
  async send(): Promise<void> {
    if (this.provider === undefined) {
      return;
    }
    const asks = await inTransaction(this.database, async () => {
      if (await this.pauses.isPaused()) {
        return [];
      }
      const now = clockNow();
      const today = dateText(now);
      const due = (await this.database
        .prepare(
          `SELECT b.id AS booking_id, b.host_id, pa.id AS account_id, COALESCE(s.schedule, 'daily') AS schedule, p.currency,
                    p.amount - p.fee - (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r
                                         WHERE r.payment_id = p.id AND r.status = 'succeeded') AS amount
               FROM payments p
               JOIN bookings b ON b.id = p.booking_id
               JOIN payout_accounts pa ON pa.host_id = b.host_id AND pa.status = 'enabled'
               LEFT JOIN payout_schedules s ON s.host_id = b.host_id
              WHERE ${OWED_CONDITIONS}
                AND (s.schedule IS NULL OR s.schedule = 'daily'
                     OR (s.weekday = ? AND NOT EXISTS (SELECT 1 FROM payouts w
                                                        WHERE w.host_id = b.host_id AND w.weekly_on = ? AND w.currency = p.currency)))
                AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.payment_id = p.id AND d.status IN ('open', 'lost'))
              ORDER BY p.seq`,
        )
        .all(today, weekdayOf(now), today)) as unknown as DueRow[];
      const at = clockIso();
      const open = this.database.prepare(
        `INSERT INTO payouts (id, host_id, account_id, reference, amount, status, created_at, weekly_on, currency)
           VALUES (?, ?, ?, ?, ?, 'opening', ?, ?, ?)`,
      );
      const line = this.database.prepare(
        'INSERT INTO payout_bookings (payout_id, booking_id, amount, live) VALUES (?, ?, ?, TRUE)',
      );
      for (const plan of plansOf(due)) {
        const id = randomUUID();
        const amount = plan.bookings.reduce((sum, booking) => sum + booking.amount, 0);
        // A payout of one booking keeps the booking's id as its reference; one of several is referenced by its own id.
        const reference = plan.bookings.length === 1 ? plan.bookings[0].booking_id : id;
        await open.run(
          id,
          plan.hostId,
          plan.accountId,
          reference,
          amount,
          at,
          plan.weekly ? today : null,
          plan.currency,
        );
        for (const booking of plan.bookings) {
          await line.run(id, booking.booking_id, booking.amount);
        }
      }
      return (await this.database
        .prepare(
          `SELECT id, account_id, reference, amount, currency FROM payouts WHERE status = 'opening' ORDER BY created_at, seq`,
        )
        .all()) as unknown as { id: string; account_id: string; reference: string; amount: number; currency: string }[];
    });
    const provider = this.provider;
    for (const ask of asks) {
      // Each ask is sent under the shared lock a pause takes exclusively, and checks the pause again first: once a pause is
      // answered, no ask is sent, and the asks not yet sent stop here. The payouts asked stay opening, and are asked on resume.
      const answer = await this.database.withSharedLock(PAYOUT_ASK_LOCK, async () => {
        if (await this.pauses.isPaused()) {
          return 'paused' as const;
        }
        try {
          return await provider.createPayout(
            ask.account_id,
            ask.amount,
            currencyOf(ask.currency),
            ask.reference,
            ask.id,
          );
        } catch (error) {
          if (error instanceof Refusal) {
            return 'refused' as const;
          }
          throw error;
        }
      });
      if (answer === 'paused') {
        break;
      }
      if (answer === 'refused') {
        continue;
      }
      // The provider's answer is kept only while the payout is still opening: a webhook that already reported it is the later word.
      await this.database
        .prepare("UPDATE payouts SET status = 'pending', provider_id = ? WHERE id = ? AND status = 'opening'")
        .run(answer.id, ask.id);
    }
  }

  /**
   * Applies the provider's report of a payout: `paid`, or `failed`. It reaches the live payout it is about: the one the provider's
   * id names, or, while OpenStay does not yet hold that id, the open payout the reference names. A payout not held, or no longer
   * live, changes nothing. A failed payout frees its bookings, so the next `send` may pay them again.
   */
  async applyReport(report: ProviderPayoutEvent, outcome: 'paid' | 'failed', settledAt: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const held = (await this.database
        .prepare(
          `SELECT id FROM payouts
              WHERE status IN ('opening', 'pending')
                AND (provider_id = ?
                     OR (provider_id IS NULL AND reference = ?
                         AND NOT EXISTS (SELECT 1 FROM payouts WHERE provider_id = ?)))`,
        )
        .all(report.id, report.reference, report.id)) as unknown as { id: string }[];
      const settle = this.database.prepare(
        'UPDATE payouts SET status = ?, provider_id = ?, settled_at = ? WHERE id = ?',
      );
      const release = this.database.prepare('UPDATE payout_bookings SET live = ? WHERE payout_id = ?');
      for (const payout of held) {
        await settle.run(outcome, report.id, settledAt, payout.id);
        await release.run(outcome !== 'failed', payout.id);
      }
    });
  }

  /**
   * The payouts of a host, most recent first, as the host lists them: each with the bookings it pays. An opening payout is listed
   * as pending. A failed payout is listed as failed, beside the payout that pays its bookings again, so the host sees both.
   */
  async listOf(hostId: string): Promise<PayoutListing[]> {
    const rows = (await this.database
      .prepare(
        `SELECT o.id, o.amount, o.currency, o.status, o.created_at, pb.booking_id
           FROM payouts o
           JOIN payout_bookings pb ON pb.payout_id = o.id
          WHERE o.host_id = ?
          ORDER BY o.created_at DESC, o.seq DESC, pb.seq`,
      )
      .all(hostId)) as unknown as {
      id: string;
      amount: number;
      currency: string;
      status: PayoutStatus;
      created_at: string;
      booking_id: string;
    }[];
    const listed = new Map<string, PayoutListing>();
    for (const row of rows) {
      const existing = listed.get(row.id);
      if (existing === undefined) {
        listed.set(row.id, {
          id: row.id,
          bookingIds: [row.booking_id],
          amount: row.amount,
          currency: currencyOf(row.currency),
          status: row.status === 'opening' ? 'pending' : row.status,
          at: row.created_at,
        });
      } else {
        existing.bookingIds.push(row.booking_id);
      }
    }
    return [...listed.values()];
  }
}

/**
 * The payouts to open for the due bookings, in the order they are due. A daily host's booking is a payout of its own; a weekly
 * host's bookings are one payout together. A booking with nothing to pay is not paid.
 */
function plansOf(due: DueRow[]): PayoutPlan[] {
  const plans = new Map<string, PayoutPlan>();
  for (const row of due) {
    if (row.amount <= 0) {
      continue;
    }
    const weekly = row.schedule === 'weekly';
    // A weekly payout is one host's, in one currency; a daily one is one booking's, so it is in that booking's currency alone.
    const key = weekly ? `weekly:${row.host_id}:${row.currency}` : `booking:${row.booking_id}`;
    let plan = plans.get(key);
    if (plan === undefined) {
      plan = { hostId: row.host_id, accountId: row.account_id, currency: row.currency, weekly, bookings: [] };
      plans.set(key, plan);
    }
    plan.bookings.push(row);
  }
  return [...plans.values()];
}
