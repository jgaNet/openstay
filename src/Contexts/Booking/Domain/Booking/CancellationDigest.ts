import { createHash } from 'node:crypto';

import { QuoteLine, totalOf } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { CancelledBy, refundableOf } from './Refund';

/** What binds an approval to a cancellation (ADR 100): the booking as it is, and what cancelling it now refunds, for who cancels. */
export interface CancellationBindingContent {
  bookingId: string;
  status: string;
  checkIn: string;
  checkOut: string;
  lines: QuoteLine[];
  currency: string;
  cancellationPolicy: string;
  /** What the cancellation would refund the traveller now, in cents, for the party cancelling: the consequence in figures. */
  refundable: number;
}

/**
 * What cancelling a booking now would refund, for the party cancelling, as the booking itself would decide it. A request still
 * waiting for its host owes nothing, so withdrawing it refunds nothing (the withdraw-a-request storm): `status` is the booking's,
 * as it is stored, the same in the digest the booking is answered with and in the one the handler recomputes.
 */
export function refundableNow({
  status,
  by,
  cancellationPolicy,
  checkIn,
  lines,
  at,
}: {
  status: string;
  by: CancelledBy;
  cancellationPolicy: string;
  checkIn: string;
  lines: QuoteLine[];
  at: Date;
}): number {
  if (status === 'requested') return 0;
  return refundableOf({ by, policy: cancellationPolicy, checkIn, lines, at });
}

/**
 * The digest of a cancellation: a SHA-256, in hex, of the booking's binding content in a fixed order — the booking, its status,
 * its dates, its total and currency, its policy, and what cancelling it now refunds for who cancels. A day that passes and
 * changes the refund, or a booking that is no longer confirmed, gives another digest, and the approval bound to the earlier one
 * is void (ADR 100). Answered with the booking, and recomputed by the handler that uses the approval.
 */
export function digestOfCancellation(content: CancellationBindingContent): string {
  const text = [
    content.bookingId,
    content.status,
    content.checkIn,
    content.checkOut,
    String(totalOf(content.lines)),
    content.currency,
    content.cancellationPolicy,
    String(content.refundable),
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
