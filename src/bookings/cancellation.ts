import type { CancellationPolicy } from '../listings/listings';
import type { QuoteLine } from '../quotes/quotes';
import { isCardFee } from '../quotes/card-fees';

/** Who cancels a booking: the traveller who made it, the host of its listing, or the platform (when the host's account is suspended). */
export const CANCELLERS = ['traveller', 'host', 'platform'] as const;
export type Canceller = (typeof CANCELLERS)[number];

/** The line recipient of the tourist tax: the city, which is refunded in full whenever a stay is cancelled. */
export const TAX_RECIPIENT = 'external';

/** How much of the rest of a total a cancellation gives back: all of it, half of it (rounded down to the cent), or none. */
type Share = 'all' | 'half' | 'none';

/**
 * The share of the rest of a total a traveller gets back, by the booking's policy and the whole days from today to
 * the check-in. The day of check-in itself gives nothing under every policy.
 */
function shareOf(policy: CancellationPolicy, days: number): Share {
  switch (policy) {
    case 'flexible':
      return days >= 1 ? 'all' : 'none';
    case 'moderate':
      if (days >= 5) return 'all';
      return days >= 1 ? 'half' : 'none';
    case 'strict':
      return days >= 7 ? 'half' : 'none';
  }
}

function sumOf(lines: QuoteLine[]): number {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}

/**
 * What a cancellation owes back, in cents. The tourist tax is refunded in full, always. When the host cancels, the
 * whole total is refundable. When the traveller cancels, the rest of the total follows the policy the booking was
 * made under, by `days`: the whole days from today to the check-in, in UTC. The card fee line is the provider's, and is
 * never refundable, whoever cancels (request 90): it is left out of every amount here.
 */
export function refundableOf(
  booking: { lines: QuoteLine[]; cancellationPolicy: CancellationPolicy },
  by: Canceller,
  days: number,
): number {
  const lines = booking.lines.filter(line => !isCardFee(line));
  if (by !== 'traveller') {
    return sumOf(lines);
  }
  const tax = sumOf(lines.filter(line => line.for === TAX_RECIPIENT));
  const rest = sumOf(lines.filter(line => line.for !== TAX_RECIPIENT));
  const share = shareOf(booking.cancellationPolicy, days);
  const restBack = share === 'all' ? rest : share === 'half' ? Math.floor(rest / 2) : 0;
  return tax + restBack;
}
