import { CommandEvent } from '@Architecture/Domain';

export interface DecideClaimPayload {
  claimId: string;
  outcome: string;
  note: string;
  /** The amount decided, in cents, for a claim the traveller opened and decided for the traveller; null when none is given (request 72). */
  amount: number | null;
}

/** An administrator decides a claim: for the traveller, for the host or rejected, with a note saying why, and an amount for the traveller. */
export class DecideClaimCommandEvent extends CommandEvent<DecideClaimPayload> {}
