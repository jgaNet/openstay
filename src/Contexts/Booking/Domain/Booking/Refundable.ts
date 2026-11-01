import { day } from '@Contexts/Booking/Domain/Calendar/Nights';
import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';

/** Who cancelled a booking: its traveller or its listing's host. */
export type CancelledBy = 'traveller' | 'host';

const DAY = 24 * 60 * 60 * 1000;

/**
 * The share of the host's lines a traveller is refunded under a policy, `daysBefore` days before the
 * check-in (0 on the day itself, negative after): `1`, `0.5` or `0` (storm cancel-a-booking).
 */
const SHARE_OF: Record<string, (daysBefore: number) => number> = {
  flexible: days => (days >= 1 ? 1 : 0),
  moderate: days => (days >= 5 ? 1 : days >= 1 ? 0.5 : 0),
  strict: days => (days >= 7 ? 0.5 : 0),
};

/** How many days from `now`'s date to the check-in date, both in UTC. */
export function daysBefore(checkIn: string, now: Date): number {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((day(checkIn)! - today) / DAY);
}

/**
 * What is refundable of a booking's lines, in cents (storm hot spot: the Booking computes it, from its own
 * policy and lines, who cancels and today's date). The tourist tax — the lines for someone outside — is
 * always refundable: no stay, no tax. When the host cancels, everything is. When the traveller cancels,
 * the rest follows the policy the booking was made under; a half is half of it added together, rounded
 * down to the cent. A policy the booking cannot know is corrupted state, a programming error.
 */
export function refundableOf({
  lines,
  policy,
  by,
  checkIn,
  now,
}: {
  lines: QuoteLine[];
  policy: string;
  by: CancelledBy;
  checkIn: string;
  now: Date;
}): number {
  const tax = lines.filter(line => line.for === 'external').reduce((sum, { amount }) => sum + amount, 0);
  const rest = lines.filter(line => line.for !== 'external').reduce((sum, { amount }) => sum + amount, 0);
  if (by === 'host') return tax + rest;
  const share = SHARE_OF[policy];
  if (!share) throw new Error(`Unknown cancellation policy ${policy}`);
  return tax + Math.floor(rest * share(daysBefore(checkIn, now)));
}
