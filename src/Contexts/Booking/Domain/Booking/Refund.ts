import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';
import { DAY_MS, dayOf } from '@Contexts/Booking/Domain/Days';

/** Who cancelled a booking: the traveller who made it, or the host of its listing. */
export type CancelledBy = 'traveller' | 'host';

/** The cancellation policies a booking was made under, as the booking keeps them from its quote. */
export type RefundPolicy = 'flexible' | 'moderate' | 'strict';

/**
 * Whole days from the day of `at` to the check-in day, in UTC: zero on the day of check-in, and negative once it has passed.
 */
export function daysBefore(checkIn: string, at: string): number {
  const checkInDay = dayOf(checkIn);
  const today = dayOf(at.slice(0, 10));
  if (checkInDay === undefined || today === undefined) {
    throw new Error(`A stored check-in or a clock reading is not a day: ${checkIn} at ${at}`);
  }
  return Math.round((checkInDay - today) / DAY_MS);
}

/**
 * What a cancellation says is owed back, in cents (ADR 9). The tourist tax is refundable in full, always: no stay, no tax.
 * The host's lines are all refundable when the host cancels; when the traveller cancels they follow the booking's policy, by
 * the days before check-in, and a half is the host's lines added together, rounded down to the cent. The platform's line is
 * zero and is never refunded. Nothing is paid here: this is what is owed, and only payments make it refunded.
 *
 * The time is a parameter, so the same booking cancelled at the same moment is refunded the same amount.
 */
export function refundableOf({
  lines,
  policy,
  cancelledBy,
  checkIn,
  at,
}: {
  lines: QuoteLine[];
  policy: string;
  cancelledBy: CancelledBy;
  checkIn: string;
  at: string;
}): number {
  const tax = sumFor(lines, 'external');
  const host = sumFor(lines, 'host');
  if (cancelledBy === 'host') return tax + host;
  return tax + hostShareUnder(policy, daysBefore(checkIn, at), host);
}

/** The part of the host's lines a traveller gets back under the policy, `days` before check-in (ADR 9). */
function hostShareUnder(policy: string, days: number, host: number): number {
  const half = Math.floor(host / 2);
  switch (policy as RefundPolicy) {
    case 'flexible':
      return days >= 1 ? host : 0;
    case 'moderate':
      if (days >= 5) return host;
      return days >= 1 ? half : 0;
    case 'strict':
      return days >= 7 ? half : 0;
    default:
      throw new Error(`A stored booking names a cancellation policy that does not exist: ${policy}`);
  }
}

function sumFor(lines: QuoteLine[], who: QuoteLine['for']): number {
  return lines.filter(line => line.for === who).reduce((sum, line) => sum + line.amount, 0);
}
