/** The side that opened a claim: the traveller, or the host side of the listing. */
export type OpenedBy = 'traveller' | 'host';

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

/** The administrator's decision, with its note, who took it and when. */
export interface ClaimDecision {
  outcome: DecisionOutcome;
  note: string;
  by: string;
  at: string;
}

/** A claim as it is kept, with the version it was read at. */
export interface ClaimSnapshot {
  id: string;
  version: number;
  bookingId: string;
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
  checkOut: string;
  tookPlace: boolean;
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

/** A decision, taken by an administrator. */
export interface DecideClaimInput {
  outcome: string;
  note: string;
  by: string;
  at: Date;
}
