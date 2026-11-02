import type { Refund } from './booking';
import type { RefundTotals } from '../payments/refund-store';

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
