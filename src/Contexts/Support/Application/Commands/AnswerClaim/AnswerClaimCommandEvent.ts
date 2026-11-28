import { CommandEvent } from '@Architecture/Domain';

export interface AnswerClaimPayload {
  claimId: string;
  text: string;
}

/** The other side of the stay answers a claim, once. */
export class AnswerClaimCommandEvent extends CommandEvent<AnswerClaimPayload> {}
