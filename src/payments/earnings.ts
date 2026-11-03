import type { Problem } from '../listings/listing-description';
import type { Movement } from './statement';

/** A year written `YYYY`: four digits. */
const YEAR_PATTERN = /^\d{4}$/;

/**
 * Reads the year a request names, as `YYYY`. A value that is not text is a 400; text that is not a year written as four digits
 * is a 422.
 */
export function describeYear(value: unknown): string | Problem {
  if (typeof value !== 'string') {
    return { status: 400, error: 'year must be a year written YYYY' };
  }
  if (!YEAR_PATTERN.test(value)) {
    return { status: 422, error: 'year must be a year written YYYY' };
  }
  return value;
}

/**
 * What happened to a host's money in one month, in cents, every amount positive: what was charged for the host's bookings,
 * the provider's fees on them, what was refunded (a lost dispute counts too: money the host had and gave back), and what was
 * paid out to the host.
 */
export interface MonthEarnings {
  /** The month, `YYYY-MM`. */
  readonly month: string;
  readonly charged: number;
  readonly fees: number;
  readonly refunded: number;
  readonly paidOut: number;
}

/** The month a movement is in, as `YYYY-MM`, by the UTC day the provider settled it on. */
const monthOf = (at: string): string => at.slice(0, 7);

/**
 * The earnings of each month of `year` (`YYYY`) in which a movement happened, in month order. Only the months with something
 * appear; a month with a charge and no refund has a `refunded` of 0. The movements are the statement's, whose amounts are
 * signed: a fee, a refund, a dispute and a payout leave the host, so they are added as their size.
 */
export function earningsByMonth(movements: readonly Movement[], year: string): MonthEarnings[] {
  const months = new Map<string, { charged: number; fees: number; refunded: number; paidOut: number }>();
  for (const movement of movements) {
    if (movement.at.slice(0, 4) !== year) {
      continue;
    }
    const month = monthOf(movement.at);
    const earned = months.get(month) ?? { charged: 0, fees: 0, refunded: 0, paidOut: 0 };
    switch (movement.type) {
      case 'charge':
        earned.charged += movement.amount;
        break;
      case 'fee':
        earned.fees -= movement.amount;
        break;
      case 'refund':
      case 'dispute':
        earned.refunded -= movement.amount;
        break;
      case 'payout':
        earned.paidOut -= movement.amount;
        break;
    }
    months.set(month, earned);
  }
  return [...months.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([month, earned]) => ({ month, ...earned }));
}
