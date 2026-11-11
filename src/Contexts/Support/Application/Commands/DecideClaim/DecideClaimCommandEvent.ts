import { CommandEvent } from '@Architecture/Domain';

export interface DecideClaimPayload {
  claimId: string;
  outcome: string;
  note: string;
}

/** An administrator decides a claim: for the traveller, for the host or rejected, with a note saying why. */
export class DecideClaimCommandEvent extends CommandEvent<DecideClaimPayload> {}
