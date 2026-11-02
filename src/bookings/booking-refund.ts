import type { Booking, Refund } from './booking';
import type { RefundTotals } from '../payments/refund-store';

/** The id a cancellation's refund is listed under: its booking's id and the word that says what the refund is. */
export function cancellationRefundId(bookingId: string): string {
  return `${bookingId}:cancellation`;
}

/**
 * What a payment of `amount` cents of `booking` is owed back by the booking's own state, not by a host's asking: all of it
 * when the booking lapsed (a payment that succeeds late is refunded), what the cancellation refunds of it when the booking
 * was cancelled, and nothing otherwise. A host's refunds may take only what is left of the payment after this.
 */
export function automaticDue(booking: Booking, amount: number): number {
  if (booking.status === 'lapsed') {
    return amount;
  }
  if (booking.status === 'cancelled' && booking.cancellation !== undefined) {
    return Math.min(booking.cancellation.refundable, amount);
  }
  return 0;
}

/**
 * The refund of a cancelled booking that is owed `refundable` cents back, of a `total` that was due. It is `refunded` once
 * the provider has refunded what is owed, `pending` while a refund is with the provider, and `owed` otherwise: before
 * OpenStay has asked, or after a refund failed or was refused. A refund that owes nothing is `owed`, never `refunded`, as
 * nothing was sent back.
 */
export function refundOf(refundable: number, total: number, totals: RefundTotals): Refund {
  const due = Math.min(refundable, total);
  if (due > 0 && totals.refunded >= due) {
    return { amount: refundable, status: 'refunded' };
  }
  if (totals.pending > 0) {
    return { amount: refundable, status: 'pending' };
  }
  return { amount: refundable, status: 'owed' };
}
