import { daysBetween } from '../listings/dates';
import type { CancellationPolicy } from '../listings/listing';
import type { Party, QuoteLine } from '../quotes/quote';
import type { CancelledBy } from './booking';

/** The part of a booking that its refund is worked out from. */
export interface RefundableStay {
  readonly lines: readonly QuoteLine[];
  readonly total: number;
  readonly cancellationPolicy: CancellationPolicy;
  readonly checkIn: string;
}

/** How much of the host's lines a traveller who cancels gets back: all of them, half of them, or none. */
type Share = 'all' | 'half' | 'none';

/** The share a traveller gets back when cancelling `days` days before check-in (negative once it has begun). */
function shareFor(policy: CancellationPolicy, days: number): Share {
  switch (policy) {
    case 'flexible':
      return days >= 1 ? 'all' : 'none';
    case 'moderate':
      if (days >= 5) {
        return 'all';
      }
      return days >= 1 ? 'half' : 'none';
    case 'strict':
      return days >= 7 ? 'half' : 'none';
  }
}

/** The sum, in cents, of the lines that are for `party`. */
function sumFor(lines: readonly QuoteLine[], party: Party): number {
  return lines.filter(line => line.for === party).reduce((sum, line) => sum + line.amount, 0);
}

/**
 * What is owed back when a stay is cancelled by `by` on the day `today` (`YYYY-MM-DD`), in cents. When the host cancels,
 * all of the total is. When the traveller cancels, the tourist tax is refunded in full, and the host's lines follow the
 * stay's policy by the days from `today` to check-in: all, half of them rounded down to the cent, or none. The
 * platform's lines are not refunded when the traveller cancels.
 */
export function refundableAmount(stay: RefundableStay, by: CancelledBy, today: string): number {
  if (by === 'host') {
    return stay.total;
  }
  const share = shareFor(stay.cancellationPolicy, daysBetween(today, stay.checkIn));
  const hostLines = sumFor(stay.lines, 'host');
  const hostRefund = share === 'all' ? hostLines : share === 'half' ? Math.floor(hostLines / 2) : 0;
  return sumFor(stay.lines, 'external') + hostRefund;
}
