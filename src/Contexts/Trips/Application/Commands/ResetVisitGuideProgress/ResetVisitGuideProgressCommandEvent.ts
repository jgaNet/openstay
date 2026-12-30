import { CommandEvent } from '@Architecture/Domain';

export interface ResetVisitGuideProgressPayload {
  tripId: string;
  visitId: string;
}

/** A traveller sets their own progress in a visit's guide back to nothing. */
export class ResetVisitGuideProgressCommandEvent extends CommandEvent<ResetVisitGuideProgressPayload> {}
