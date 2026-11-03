/**
 * The kinds of movement of money a statement shows: a payment of a booking (`charge`), the provider's fee for it (`fee`), a
 * refund (`refund`), a dispute the provider closed as lost (`dispute`) and a payout to the host (`payout`).
 */
export const MOVEMENT_TYPES = ['charge', 'fee', 'refund', 'dispute', 'payout'] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/**
 * One movement of money of a host's booking, in cents: positive when it comes to the host, negative when it leaves. `at` is
 * the time the provider said it happened, as its webhook was handled.
 */
export interface Movement {
  readonly at: string;
  readonly type: MovementType;
  /** The booking the movement is of, or for a payout the reference it was paid under: a booking's id, or a payout of several's own id. */
  readonly bookingId: string;
  readonly amount: number;
}

/** A statement over a range of days: its movements in the range, oldest first, and what OpenStay holds for the host by its end. */
export interface Statement {
  readonly lines: readonly Movement[];
  readonly balance: number;
}

const RANK: Record<MovementType, number> = { charge: 0, fee: 1, refund: 2, dispute: 3, payout: 4 };

/**
 * Orders movements oldest first. Movements at the same time are grouped by booking, and within a booking a charge comes
 * before its fee, so that a payment's fee never comes before its charge, whatever else settled at the same moment.
 */
function oldestFirst(a: Movement, b: Movement): number {
  if (a.at !== b.at) {
    return a.at < b.at ? -1 : 1;
  }
  if (a.bookingId !== b.bookingId) {
    return a.bookingId < b.bookingId ? -1 : 1;
  }
  return RANK[a.type] - RANK[b.type];
}

/** The UTC day of a time, as `YYYY-MM-DD`. */
const dayOf = (at: string): string => at.slice(0, 10);

/**
 * The statement over the range from the day `from` up to the day before `to`, both `YYYY-MM-DD`, of `movements`. The lines
 * are the movements on a day of the range. The balance is the sum of every movement up to the end of the range, the days
 * before `from` too: what OpenStay holds for the host by then.
 */
export function statementOf(movements: readonly Movement[], from: string, to: string): Statement {
  const upToEnd = movements.filter(movement => dayOf(movement.at) < to).sort(oldestFirst);
  return {
    lines: upToEnd.filter(movement => dayOf(movement.at) >= from),
    balance: upToEnd.reduce((sum, movement) => sum + movement.amount, 0),
  };
}
