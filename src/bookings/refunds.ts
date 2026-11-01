import { nightsBetween } from '../dates';
import { CancellationPolicy } from '../listings/listings';
import { QuoteLine } from '../quotes/quotes';

/** Who cancelled a booking. */
export type Canceller = 'traveller' | 'host';

/** The share of the host's lines a traveller gets back, by policy and whole days before the check-in. */
export function refundableShare(policy: CancellationPolicy, daysBefore: number): 'all' | 'half' | 'nothing' {
  switch (policy) {
    case 'flexible':
      return daysBefore >= 1 ? 'all' : 'nothing';
    case 'moderate':
      return daysBefore >= 5 ? 'all' : daysBefore >= 1 ? 'half' : 'nothing';
    case 'strict':
      return daysBefore >= 7 ? 'half' : 'nothing';
  }
}

/**
 * What is owed back when a booking is cancelled on `today` (UTC, `YYYY-MM-DD`): the tourist tax always,
 * everything when the host cancels, and when the traveller cancels, the rest by the booking's policy.
 * A half is rounded down to the cent.
 */
export function refundableAmount(
  booking: { lines: QuoteLine[]; cancellationPolicy: CancellationPolicy; checkIn: string },
  by: Canceller,
  today: string,
): number {
  const sum = (lines: QuoteLine[]) => lines.reduce((total, line) => total + line.amount, 0);
  const tax = sum(booking.lines.filter(line => line.for === 'external'));
  const rest = sum(booking.lines.filter(line => line.for !== 'external'));
  if (by === 'host') return tax + rest;
  const share = refundableShare(booking.cancellationPolicy, nightsBetween(today, booking.checkIn));
  return tax + (share === 'all' ? rest : share === 'half' ? Math.floor(rest / 2) : 0);
}
