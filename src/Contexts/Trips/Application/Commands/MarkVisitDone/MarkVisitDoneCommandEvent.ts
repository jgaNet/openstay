import { CommandEvent } from '@Architecture/Domain';

export interface MarkVisitDonePayload {
  tripId: string;
  visitId: string;
  done: boolean;
}

/** A member marks a visit done, or not done again. */
export class MarkVisitDoneCommandEvent extends CommandEvent<MarkVisitDonePayload> {}
