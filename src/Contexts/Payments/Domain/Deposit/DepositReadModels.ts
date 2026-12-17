/**
 * Where an event venue's deposit is (the event-venues storm): `requested` until the day before the event, `held` on the traveller's
 * card, `hold-failed` when the card refused it, `released` once let go of, `waived` when the host kept the event without it, `captured`
 * once an administrator decided a damage was taken from it.
 */
export type DepositStatus = 'requested' | 'held' | 'hold-failed' | 'released' | 'waived' | 'captured';

/** A deposit as its traveller and its host read it. Every amount is in the minor unit of `currency`. */
export interface DepositView {
  bookingId: string;
  amount: number;
  currency: string;
  status: DepositStatus;
  /** The day it is held on, YYYY-MM-DD: the day before the event. */
  holdOn: string;
  /** The day it is released on when no damage is declared, YYYY-MM-DD: three days after the event's end. */
  releaseOn: string;
  /** Why the provider could not hold it; null unless its hold failed. */
  failure: string | null;
  /** Whether the host declared a damage against it, undecided or decided. */
  claimed: boolean;
  /** The id of the host's damage claim against it, born in Support; null until one is declared. */
  claimId: string | null;
  /** What an administrator decided the damage costs, taken from it; null until then. */
  captured: number | null;
}

/** A deposit as its read answers it: with what binds an approval to waiving it as it stands (ADR 100). */
export interface DepositReadView extends DepositView {
  digest: string;
}
