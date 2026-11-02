import { randomUUID } from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { iso, today, weekday, WEEKDAYS } from './dates';
import { bodyOf, notAllowed, string } from './http';
import { all, Database, one, run, transaction } from './db';
import { moved, refundsTotal } from './money';
import { host } from './payments';
import { PaymentProvider } from './provider';

/**
 * What is due to hosts (request 33): each paid booking whose check-in has begun, not lapsed, not yet in
 * a payout pending or paid, is owed what was paid less the provider's fee less what was refunded of
 * it. A booking cancelled after it was paid is owed what was not refunded. A dispute open holds it,
 * and a dispute lost leaves nothing more to pay (request 39).
 */
async function dueBookings(db: Database, hostId: string, now: number) {
  const bookings = await all(
    db,
    `SELECT b.id, b.paid_amount, b.fee FROM bookings b
     WHERE b.host_id = ? AND b.payment_id IS NOT NULL AND b.status != 'lapsed' AND b.check_in <= ?
       AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.booking_id = b.id AND d.status IN ('open', 'lost'))
       AND NOT EXISTS (SELECT 1 FROM payout_items i JOIN payouts p ON p.id = i.payout_id
         WHERE i.booking_id = b.id AND p.status IN ('pending', 'paid'))
     ORDER BY b.check_in, b.id`,
    hostId,
    today(now),
  );
  const due: { bookingId: string; amount: number }[] = [];
  for (const booking of bookings) {
    const amount = Number(booking.paid_amount) - Number(booking.fee) - (await refundsTotal(db, String(booking.id)));
    if (amount > 0) due.push({ bookingId: String(booking.id), amount });
  }
  return due;
}

/**
 * Records the payouts due to every host with an enabled account: one per booking for a host paid
 * `daily` (request 33), and for a host paid `weekly`, on their weekday only, one of everything due
 * (request 47). A payout of one booking has the booking's id as its reference; one of several, its own.
 */
export async function recordPayouts(db: Database, now = Date.now()) {
  await transaction(db, async () => {
    const accounts = await all(
      db,
      `SELECT a.host_id, a.provider_id, s.schedule, s.weekday FROM payout_accounts a
       LEFT JOIN payout_schedules s ON s.host_id = a.host_id
       WHERE a.status = 'enabled' AND a.provider_id IS NOT NULL`,
    );
    for (const account of accounts) {
      const weekly = account.schedule === 'weekly';
      if (weekly && account.weekday !== WEEKDAYS[weekday(today(now))]) continue;
      const due = await dueBookings(db, String(account.host_id), now);
      for (const items of weekly ? (due.length > 0 ? [due] : []) : due.map(each => [each])) {
        const id = randomUUID();
        await run(
          db,
          `INSERT INTO payouts (id, host_id, account, amount, reference, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
          id,
          String(account.host_id),
          String(account.provider_id),
          items.reduce((sum, each) => sum + each.amount, 0),
          items.length === 1 ? items[0].bookingId : id,
          now,
        );
        for (const each of items)
          await run(
            db,
            'INSERT INTO payout_items (payout_id, booking_id, amount) VALUES (?, ?, ?)',
            id,
            each.bookingId,
            each.amount,
          );
      }
    }
  });
}

/**
 * Asks the provider for each payout recorded and not yet asked, under the payout's own id as the key:
 * once, even across a crash. One the provider refuses (the account is no longer enabled) is void, and
 * what it carried is due again.
 */
export async function sendPayouts(db: Database, provider: PaymentProvider) {
  const unsent = await all(
    db,
    `SELECT * FROM payouts WHERE status = 'pending' AND provider_id IS NULL ORDER BY created_at`,
  );
  for (const payout of unsent) {
    const id = String(payout.id);
    const answer = await provider.post(
      '/payouts',
      { account: String(payout.account), amount: Number(payout.amount), reference: String(payout.reference) },
      `payout-${id}`,
    );
    if (answer.status === 200 || answer.status === 201)
      await run(
        db,
        'UPDATE payouts SET provider_id = ? WHERE id = ? AND provider_id IS NULL',
        String(answer.body.id),
        id,
      );
    else if (answer.status >= 400 && answer.status < 500)
      await run(db, `UPDATE payouts SET status = 'void' WHERE id = ? AND provider_id IS NULL`, id);
  }
}

/**
 * A payout's word (requests 33, 34 and 29): `paid` or `failed` once the provider says so, from
 * `pending` only, so that a success is final. A failed payout's bookings are due again.
 */
export async function payoutEvent(db: Database, type: string, data: Record<string, unknown>) {
  const providerId = String(data.id);
  let payout = await one(db, 'SELECT * FROM payouts WHERE provider_id = ?', providerId);
  if (!payout) {
    // One OpenStay asked for, whose answer it did not keep yet: by its reference and its amount.
    payout = await one(
      db,
      `SELECT * FROM payouts WHERE reference = ? AND amount = ? AND status = 'pending' AND provider_id IS NULL
       ORDER BY created_at LIMIT 1`,
      String(data.reference),
      Number(data.amount),
    );
    if (!payout) return;
    await run(db, 'UPDATE payouts SET provider_id = ? WHERE id = ?', providerId, String(payout.id));
  }
  if (payout.status !== 'pending') return;
  const status = type === 'payout.paid' ? 'paid' : type === 'payout.failed' ? 'failed' : undefined;
  if (!status) return;
  const now = Date.now();
  await run(db, 'UPDATE payouts SET status = ?, settled_at = ? WHERE id = ?', status, now, String(payout.id));
  if (status === 'paid')
    for (const item of await all(db, 'SELECT * FROM payout_items WHERE payout_id = ?', String(payout.id)))
      await moved(db, {
        bookingId: String(item.booking_id),
        type: 'payout',
        amount: -Number(item.amount),
        reference: String(payout.reference),
        at: now,
      });
}

const SCHEDULES = ['daily', 'weekly'];

/** A host lists their own payouts, the most recent first (request 33), and chooses when they are paid (47). */
export function payoutRoutes(app: FastifyInstance, db: Database) {
  app.put('/hosts/me/payout-schedule', async (request, reply) => {
    const caller = await host(db, request);
    const body = bodyOf(request);
    const schedule = string(body, 'schedule');
    const day = body.weekday === undefined || body.weekday === null ? null : string(body, 'weekday');
    if (!SCHEDULES.includes(schedule)) throw notAllowed('unknown-schedule');
    if (schedule === 'weekly' && (day === null || !WEEKDAYS.includes(day))) throw notAllowed('invalid-weekday');
    await transaction(db, () =>
      run(
        db,
        `INSERT INTO payout_schedules (host_id, schedule, weekday) VALUES (?, ?, ?)
         ON CONFLICT (host_id) DO UPDATE SET schedule = excluded.schedule, weekday = excluded.weekday`,
        caller.id,
        schedule,
        schedule === 'weekly' ? day : null,
      ),
    );
    return reply.code(204).send();
  });

  app.get('/hosts/me/payout-schedule', async request => {
    const caller = await host(db, request);
    const row = await one(db, 'SELECT schedule, weekday FROM payout_schedules WHERE host_id = ?', caller.id);
    return { schedule: row?.schedule ?? 'daily', weekday: row?.weekday ?? null };
  });

  app.get('/hosts/me/payouts', async request => {
    const caller = await host(db, request);
    const payouts = await all(
      db,
      `SELECT * FROM payouts WHERE host_id = ? AND status != 'void' ORDER BY created_at DESC, seq DESC`,
      caller.id,
    );
    return Promise.all(
      payouts.map(async payout => ({
        id: payout.id,
        bookingIds: (
          await all(
            db,
            'SELECT booking_id FROM payout_items WHERE payout_id = ? ORDER BY booking_id',
            String(payout.id),
          )
        ).map(item => item.booking_id),
        amount: payout.amount,
        status: payout.status,
        at: iso(Number(payout.created_at)),
      })),
    );
  });
}
