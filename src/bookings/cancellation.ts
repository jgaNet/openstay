import type { CancellationPolicy } from '../listings/listings';
import type { QuoteLine } from '../quotes/quotes';

/** Who cancelled a booking: the traveller who made it, or the host of its listing. */
export type CancelledBy = 'traveller' | 'host';

/** A cancelled booking's cancellation: who, when, and what is owed back, in cents. */
export interface Cancellation {
  by: CancelledBy;
  at: string;
  refundable: number;
}

/**
 * A cancelled booking's refund. The amount is what the cancellation owes back, in cents. The status says where that money is:
 * `owed` until OpenStay has asked the provider for it (or when nothing was paid), `pending` while the provider works on it, and
 * `refunded` once the provider says it succeeded.
 */
export interface Refund {
  amount: number;
  status: 'owed' | 'pending' | 'refunded';
}

/** The sum of the lines that are for `party`, in cents. */
export function amountFor(lines: QuoteLine[], party: QuoteLine['for']): number {
  return lines.filter(line => line.for === party).reduce((sum, line) => sum + line.amount, 0);
}

/**
 * What a traveller gets back of the host's lines, given the days from today to check-in. Once the check-in day has
 * passed (`days` below 0), nothing of them is owed back. A half is rounded down to the cent.
 */
function hostShareRefundable(policy: CancellationPolicy, days: number, hostTotal: number): number {
  const half = Math.floor(hostTotal / 2);
  switch (policy) {
    case 'flexible':
      return days >= 1 ? hostTotal : 0;
    case 'moderate':
      if (days >= 5) {
        return hostTotal;
      }
      return days >= 1 ? half : 0;
    case 'strict':
      return days >= 7 ? half : 0;
  }
}

/**
 * What a cancellation makes owed back, in cents. A host's cancellation returns everything. A traveller's returns the
 * tourist tax in full (the lines `external`, no stay and no tax), and of the host's lines what the booking's policy
 * allows for `daysBeforeCheckIn`. The platform takes nothing, so its line is not owed back.
 */
export function refundableOf({
  lines,
  policy,
  by,
  daysBeforeCheckIn,
}: {
  lines: QuoteLine[];
  policy: CancellationPolicy;
  by: CancelledBy;
  daysBeforeCheckIn: number;
}): number {
  if (by === 'host') {
    return lines.reduce((sum, line) => sum + line.amount, 0);
  }
  const touristTax = amountFor(lines, 'external');
  const hostTotal = amountFor(lines, 'host');
  return touristTax + hostShareRefundable(policy, daysBeforeCheckIn, hostTotal);
}
