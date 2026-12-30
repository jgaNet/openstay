import { CommandEvent } from '@Architecture/Domain';

export interface RemoveVisitGuidePayload {
  tripId: string;
  visitId: string;
}

/** A member removes the guide of a visit. */
export class RemoveVisitGuideCommandEvent extends CommandEvent<RemoveVisitGuidePayload> {}
