import { CommandEvent } from '@Architecture/Domain';

import { VisitInput } from '@Contexts/Trips/Domain/Trip/DTOs';

export interface ChangeVisitPayload {
  tripId: string;
  visitId: string;
  changes: Partial<VisitInput>;
}

/** A member changes a visit. */
export class ChangeVisitCommandEvent extends CommandEvent<ChangeVisitPayload> {}
