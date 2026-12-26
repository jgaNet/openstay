import { CommandEvent } from '@Architecture/Domain';

export interface PassProposalPayload {
  tripId: string;
  stageId: string;
  proposalId: string;
}

/** A member passes a proposal of a stage, an event or a place to visit: it is not proposed to them again there. */
export class PassProposalCommandEvent extends CommandEvent<PassProposalPayload> {}
