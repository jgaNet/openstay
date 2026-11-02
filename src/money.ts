import { iso } from './dates';
import { Database, one, Row } from './db';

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
  const common = { dueBy: iso(Number(booking.due_by)) };
  if (booking.payment_id)
    return { status: 'paid', amount: Number(booking.paid_amount), fee: Number(booking.fee), ...common };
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
