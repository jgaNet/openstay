import { randomUUID } from 'node:crypto';
import { iso } from './dates';
import { all, Database, one, Row, run } from './db';

/** The provider's payment of a booking that is under way: asked for, and neither succeeded nor failed. */
export const openPayment = (db: Database, bookingId: string) =>
  one(
    db,
    `SELECT * FROM payments WHERE booking_id = ? AND status IN ('requires_payment', 'requires_action')
     ORDER BY created_at DESC LIMIT 1`,
    bookingId,
  );

/**
 * A booking's payment as it reads (requests 27 and 28): `null` while it owes nothing (a request still
 * waiting); `due` until a payment is under way, `pending` (or `requires_action`) while it is, `paid`
 * once the provider said a payment succeeded.
 */
export async function paymentOf(db: Database, booking: Row) {
  if (booking.due_by === null || booking.due_by === undefined) return null;
  // A dispute open holds the payment (request 39); the last one closed says how it ended.
  const disputes = await all(
    db,
    'SELECT status FROM disputes WHERE booking_id = ? ORDER BY COALESCE(closed_at, created_at)',
    String(booking.id),
  );
  const closed = disputes.filter(each => each.status !== 'open').pop();
  const common = {
    dueBy: iso(Number(booking.due_by)),
    refunded: Number(booking.refunded),
    verified: false,
    disputed: disputes.some(each => each.status === 'open'),
    ...(closed && { dispute: { outcome: closed.status } }),
  };
  if (booking.payment_id)
    return {
      status: 'paid',
      amount: Number(booking.paid_amount),
      fee: Number(booking.fee),
      ...common,
      // Only a payment the provider said succeeded is verified (request 36).
      verified: true,
    };
  if (booking.declared) return { status: 'declared', amount: Number(booking.total), fee: 0, ...common };
  const open = await openPayment(db, String(booking.id));
  if (open)
    return {
      status: open.status === 'requires_action' ? 'requires_action' : 'pending',
      amount: Number(open.amount),
      fee: 0,
      ...common,
      ...(open.status === 'requires_action' && { actionUrl: open.action_url }),
    };
  return { status: 'due', amount: Number(booking.total), fee: 0, ...common };
}

/** A booking's step in its history (request 9). */
export const recordStep = (db: Database, bookingId: string, status: string, by: string | null, at: number) =>
  run(
    db,
    'INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)',
    bookingId,
    status,
    by,
    at,
  );

/**
 * Lapses the booking, by nobody, when it is still confirmed and unpaid past its deadline (request 30):
 * its nights are free again, since only a confirmed booking holds them. Gives whether it lapsed.
 */
export async function lapseIfOverdue(db: Database, bookingId: string, now = Date.now()): Promise<boolean> {
  const lapsed = await run(
    db,
    `UPDATE bookings SET status = 'lapsed' WHERE id = ? AND status = 'confirmed' AND payment_id IS NULL
       AND due_by IS NOT NULL AND due_by <= ? AND declared = 0`,
    bookingId,
    now,
  );
  if (lapsed > 0) await recordStep(db, bookingId, 'lapsed', null, now);
  return lapsed > 0;
}

/**
 * What the refunds of the booking's payment add up to, whatever their state: none of it may be refunded
 * twice. A second payment of a paid booking, refunded whole, is not the booking's.
 */
export const refundsTotal = async (db: Database, bookingId: string) =>
  Number(
    (
      await one(
        db,
        `SELECT COALESCE(SUM(amount), 0) AS total FROM refunds WHERE booking_id = ? AND kind != 'excess'`,
        bookingId,
      )
    )?.total,
  );

/**
 * Records a refund OpenStay owes (requests 30 to 32): `owed` until the work nobody asks for asks the
 * provider, which it does once the booking's payment is known.
 */
export async function addRefund(
  db: Database,
  refund: { bookingId: string; kind: string; amount: number; reason?: string; by?: string; paymentId?: string },
) {
  const id = randomUUID();
  await run(
    db,
    `INSERT INTO refunds (id, booking_id, kind, amount, reason, by_account, payment_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'owed', ?)`,
    id,
    refund.bookingId,
    refund.kind,
    refund.amount,
    refund.reason ?? null,
    refund.by ?? null,
    refund.paymentId ?? null,
    Date.now(),
  );
  return id;
}

/**
 * The cancellation's refund of a paid booking (request 31): what the cancellation made refundable, or
 * what is left of what was paid when the host's own refunds left less. Nothing when that is nothing,
 * or when the payment was declared by the host (request 36).
 */
export async function refundCancellation(db: Database, bookingId: string) {
  const booking = (await one(db, 'SELECT * FROM bookings WHERE id = ?', bookingId))!;
  if (booking.status !== 'cancelled' || !booking.payment_id) return;
  if (await one(db, `SELECT id FROM refunds WHERE booking_id = ? AND kind = 'cancellation'`, bookingId)) return;
  const left = Number(booking.paid_amount) - (await refundsTotal(db, bookingId));
  const amount = Math.min(Number(booking.refundable), left);
  if (amount > 0) await addRefund(db, { bookingId, kind: 'cancellation', amount });
}

/** The refund a cancelled (or lapsed) booking shows: where the money it owes back is (request 31). */
export async function refundOf(db: Database, booking: Row) {
  const kind = booking.status === 'lapsed' ? 'lapse' : 'cancellation';
  const row = await one(
    db,
    'SELECT amount, status FROM refunds WHERE booking_id = ? AND kind = ? ORDER BY created_at LIMIT 1',
    String(booking.id),
    kind,
  );
  if (row) return { amount: Number(row.amount), status: String(row.status) };
  return booking.status === 'cancelled' ? { amount: booking.refundable, status: 'owed' } : undefined;
}

/**
 * A movement of money OpenStay saw, when the provider said it happened (request 35): money coming to
 * the host positive, money leaving negative, under the reference the provider knows it by.
 */
export async function moved(
  db: Database,
  movement: { bookingId: string; type: string; amount: number; reference: string; at: number },
) {
  const booking = await one(db, 'SELECT host_id FROM bookings WHERE id = ?', movement.bookingId);
  if (!booking) return;
  await run(
    db,
    'INSERT INTO ledger (booking_id, host_id, type, amount, reference, at) VALUES (?, ?, ?, ?, ?, ?)',
    movement.bookingId,
    String(booking.host_id),
    movement.type,
    movement.amount,
    movement.reference,
    movement.at,
  );
}

/**
 * A receipt for money of a traveller's that moved (request 46): numbered from 1 across OpenStay, with
 * no gap and no number given twice, since it is numbered in the transaction that records the move and
 * every such transaction runs after the one before. `source` (the payment or the refund) has one.
 */
export async function issueReceipt(
  db: Database,
  receipt: { kind: 'payment' | 'refund'; bookingId: string; amount: number; source: string; at: number },
) {
  if (await one(db, 'SELECT number FROM receipts WHERE source = ?', receipt.source)) return;
  const booking = await one(db, 'SELECT traveller_id FROM bookings WHERE id = ?', receipt.bookingId);
  if (!booking) return;
  const last = await one(db, 'SELECT COALESCE(MAX(number), 0) AS number FROM receipts');
  await run(
    db,
    'INSERT INTO receipts (number, kind, booking_id, traveller_id, amount, source, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    Number(last?.number) + 1,
    receipt.kind,
    receipt.bookingId,
    String(booking.traveller_id),
    receipt.amount,
    receipt.source,
    receipt.at,
  );
}
