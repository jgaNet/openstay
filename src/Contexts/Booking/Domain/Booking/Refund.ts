import { DAY_MS, parseDay } from '@Contexts/Booking/Domain/Night';
import { CARD_FEE_LABEL, QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/**
 * Who cancels a booking: the traveller who made it, the host of its listing, or the platform, when the host's account was
 * suspended and its stays to come are cancelled (request 66).
 */
export type CancelledBy = 'traveller' | 'host' | 'platform';

/**
 * Whole days from the UTC day of `at` up to the check-in day: 0 on the day of check-in, negative once it has begun.
 * Both are UTC midnights, so the difference is a whole number of days.
 */
export function daysBefore(checkIn: string, at: Date): number {
  const today = parseDay(at.toISOString().slice(0, 10)) as Date;
  const arrival = parseDay(checkIn) as Date;
  return Math.round((arrival.getTime() - today.getTime()) / DAY_MS);
}

/**
 * What a cancellation owes back, in cents. The tourist tax (the lines a city takes, `external`) is refunded in full,
 * always; the card fee line (feature 90) is never refunded. Everything else is the rest of the total: a host cancelling refunds all of it; a traveller refunds what the
 * booking's own policy allows by the days before check-in (flexible: all, 1 day or more before; moderate: all from 5
 * days before, half from 1 to 4; strict: half from 7 days before). A half is rounded down to the cent.
 */
export function refundableOf({
  by,
  policy,
  checkIn,
  lines,
  at,
}: {
  by: CancelledBy;
  policy: string;
  checkIn: string;
  lines: QuoteLine[];
  at: Date;
}): number {
  // The card fee line is the provider's and is never refunded, whoever cancels (feature 90).
  const tax = sumOf(lines.filter(line => line.for === 'external' && line.label !== CARD_FEE_LABEL));
  const rest = sumOf(lines.filter(line => line.for !== 'external'));
  // A host's cancellation, and the platform's for a suspended host, refund all of it.
  if (by === 'host' || by === 'platform') return tax + rest;
  return tax + shareOf(policy, daysBefore(checkIn, at), rest);
}

/** The part of the rest of the total the booking's policy refunds `days` before check-in. */
function shareOf(policy: string, days: number, rest: number): number {
  const half = Math.floor(rest / 2);
  switch (policy) {
    case 'flexible':
      return days >= 1 ? rest : 0;
    case 'moderate':
      if (days >= 5) return rest;
      return days >= 1 ? half : 0;
    case 'strict':
      return days >= 7 ? half : 0;
    default:
      // A policy is one Listings chose from its list, and the booking kept it: any other value is corrupted state.
      throw new Error(`Unknown cancellation policy: ${policy}`);
  }
}

function sumOf(lines: QuoteLine[]): number {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}
