import { CommandEvent } from '@Architecture/Domain';

export interface StartVisitGuidePayload {
  tripId: string;
  visitId: string;
  /** The step to start at; none: where they were, else the first they have not finished. */
  stepId?: string | null;
}

/** A traveller starts a visit's guide, or resumes it. */
export class StartVisitGuideCommandEvent extends CommandEvent<StartVisitGuidePayload> {}
