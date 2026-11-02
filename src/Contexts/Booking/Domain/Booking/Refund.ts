/** Who cancelled a booking: the traveller who made it, or the host of its listing. */
export const CancelledBy = {
  TRAVELLER: 'traveller',
  HOST: 'host',
} as const;

export type CancelledBy = (typeof CancelledBy)[keyof typeof CancelledBy];

/**
 * The state of a cancelled booking's refund: `owed` until OpenStay has asked the provider, `pending` while the provider works
 * on it, and `refunded` only when the provider says it succeeded. A booking never paid keeps it `owed`.
 */
export const RefundStatus = {
  OWED: 'owed',
  PENDING: 'pending',
  REFUNDED: 'refunded',
} as const;

export type RefundStatus = (typeof RefundStatus)[keyof typeof RefundStatus];

/** One line of a booking as the quote showed it, for whom it is and how much, in cents. */
export interface RefundableLine {
  for: string;
  amount: number;
}

/** What a policy gives back of the host's lines, by how many days before check-in the cancellation is made. */
export type HostShare = 'all' | 'half' | 'nothing';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The share of the host's lines a traveller gets back under `policy`, `days` days before check-in (a negative number
 * once the check-in has passed). An unknown policy is a stored value the listing never allowed: a programming error.
 */
export function hostShare(policy: string, days: number): HostShare {
  switch (policy) {
    case 'flexible':
      return days >= 1 ? 'all' : 'nothing';
    case 'moderate':
      if (days >= 5) return 'all';
      return days >= 1 ? 'half' : 'nothing';
    case 'strict':
      return days >= 7 ? 'half' : 'nothing';
    default:
      throw new Error(`Unknown cancellation policy: ${policy}`);
  }
}

/** The whole days from `at` (today, in UTC) to the check-in date (YYYY-MM-DD). */
export function daysUntil(checkIn: string, at: Date): number {
  const today = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  const arrival = Date.parse(`${checkIn}T00:00:00Z`);
  return Math.round((arrival - today) / DAY_MS);
}

/**
 * What a cancellation owes back, in cents. The tourist tax is refunded in full whoever cancels and whenever, since no
 * stay means no tax. A host's cancellation refunds everything. A traveller's refunds the tax and the host's lines
 * under the booking's policy; a half is rounded down to the cent.
 */
export function refundableAmount({
  lines,
  checkIn,
  policy,
  by,
  at,
}: {
  lines: RefundableLine[];
  checkIn: string;
  policy: string;
  by: CancelledBy;
  at: Date;
}): number {
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  if (by === CancelledBy.HOST) return total;

  const tax = sumFor(lines, 'external');
  const hostLines = sumFor(lines, 'host');
  const share = hostShare(policy, daysUntil(checkIn, at));
  const hostRefund = share === 'all' ? hostLines : share === 'half' ? Math.floor(hostLines / 2) : 0;
  return tax + hostRefund;
}

function sumFor(lines: RefundableLine[], who: string): number {
  return lines.filter(line => line.for === who).reduce((sum, line) => sum + line.amount, 0);
}
