/** The side that opened a claim: the traveller, or the host side of the listing. */
export type OpenedBy = 'traveller' | 'host';

/**
 * What a claim is about: `stay`, a claim on a stay that took place (request 71), or `damage`, a host's claim against the deposit an event
 * venue held (the event-venues storm).
 */
export type ClaimKind = 'stay' | 'damage';

/** The status of a claim: open until answered, answered until decided, decided once. */
export type ClaimStatus = 'open' | 'answered' | 'decided';

/** An administrator's outcome: the claim is for the traveller, for the host, or rejected. */
export type DecisionOutcome = 'traveller' | 'host' | 'rejected';

/** The other side's answer, with the account that gave it and when. */
export interface ClaimAnswer {
  text: string;
  by: string;
  at: string;
}

/**
 * The administrator's decision, with its note, who took it and when. `amount` is the amount decided, in cents, for a claim the traveller
 * opened and decided for the traveller (request 72), or for a damage claim decided for the host, taken from the deposit (the event-venues
 * storm), and null for every other decision.
 */
export interface ClaimDecision {
  outcome: DecisionOutcome;
  note: string;
  by: string;
  at: string;
  amount: number | null;
}

/** A claim as it is kept, with the version it was read at. */
export interface ClaimSnapshot {
  id: string;
  version: number;
  bookingId: string;
  /** Absent in a claim kept before damages were claimed: a claim on a stay. */
  kind?: ClaimKind;
  openedBy: OpenedBy;
  openedById: string;
  amount: number;
  description: string;
  createdAt: string;
  answer: ClaimAnswer | null;
  decision: ClaimDecision | null;
}

/** What is needed to open a claim: the booking's stay as Booking states it, and the day and instant the clock gives. */
export interface OpenClaimInput {
  bookingId: string;
  openedBy: OpenedBy;
  openedById: string;
  amount: number;
  description: string;
  checkIn: string;
  checkOut: string;
  /** Whether the stay has begun: confirmed, checked in, and not unpaid past its deadline. */
  begun: boolean;
  alreadyUndecided: boolean;
  today: string;
  at: Date;
}

/**
 * The deposit an event venue holds, as Payments says it to Support: its amount, whether it is held and not yet claimed, and the day it is
 * released on (the event-venues storm).
 */
export interface HeldDeposit {
  amount: number;
  held: boolean;
  releaseOn: string;
}

/** What is needed for the host side to claim a damage against the deposit of a booking (the event-venues storm). */
export interface OpenDamageClaimInput {
  bookingId: string;
  openedById: string;
  amount: number;
  description: string;
  deposit: HeldDeposit | null;
  alreadyUndecided: boolean;
  today: string;
  at: Date;
}

/** An answer, given by a side of the stay that did not open the claim. */
export interface AnswerClaimInput {
  text: string;
  by: string;
  side: OpenedBy;
  at: Date;
}

/** A decision, taken by an administrator. `amount` is the amount given, or null when none was (request 72). */
export interface DecideClaimInput {
  outcome: string;
  note: string;
  amount: number | null;
  by: string;
  at: Date;
}
