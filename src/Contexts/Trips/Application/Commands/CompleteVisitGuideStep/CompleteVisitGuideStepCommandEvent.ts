import { CommandEvent } from '@Architecture/Domain';

export interface CompleteVisitGuideStepPayload {
  tripId: string;
  visitId: string;
  stepId: string;
}

/** A traveller finishes a step of a visit's guide. */
export class CompleteVisitGuideStepCommandEvent extends CommandEvent<CompleteVisitGuideStepPayload> {}
